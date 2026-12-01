---
type: Concept/SessionHistory
status: archived
period: 2026-11-01..2026-11-30
source: .claude/state/current-state.md (rotated entries)
tags: [history, sessions, 2026-11]
---

# Session history — November 2026

Entries rotated out of `current-state.md` by [session-lifecycle](../../protocols/session-lifecycle.md), verbatim, newest first (only the relative link prefixes are adjusted for this folder's depth).

Back to [history index](./index.md).

<!-- session 2026-11-30 zoom-h1h4-phase-b -->

> **Ad-hoc session (2026-11-30 to 2026-12-01), branch `feat/zoom-h1-h4-candles` (worktree `.claude/worktrees/zoom-h1h4`):
> ZOOM-H1H4 Phase B on the Vercel Preview of [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557)
> is run and Gate G-B waits for Davin: `B1` to `B6` and `B8` to `B10` pass; `B7` and the PRO news lines are not
> testable. Details in section 12 of the [handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** accept Gate G-B (the PR is not to be merged before it; the merge needs its own yes).
> **Changed & verified:** documents only (uncommitted); no product code. Davin copied `XAUUSD` `M5`/`M15` candles into
> `davintrade-dev-db` (checksums equal); 12 `H1`/`H4` candles from the route equal SQL 2; Padlock TF holds; `H4` reads
> about 0.6 s; no runtime error line for the candle route. At 375 px, 720 bars do not fit (known limit).
> **Unconfirmed / found:** forming candle, news lines, drawn candles on PRO, a real phone; a resized window does not
> refit the panes. The Executor queried no database.

<!-- session 2026-11-30 zoom-h1h4-phase-a -->

> **Ad-hoc session (2026-11-30), branch `feat/zoom-h1-h4-candles` (worktree `.claude/worktrees/zoom-h1h4`, base
> `43a2caa1`): ZOOM-H1H4 Phase A is built and verified; [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557)
> is open and Gate G-A waits for Davin; details in section 12 of the
> [handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** accept Gate G-A (the PR is not to be merged yet); for Phase B, sign in on the Preview with
> existing PRO and FREE accounts, knowing the Preview uses the Production database and each sign-in writes a session
> row there.
> **Changed & verified:** the OHLCV route builds `H1`/`H4` from stored `M15` rows; each zoom profile asks its own bar
> counts. `tsc` and lint pass, `test:ci` 655 suites / 21,866 tests passed, build 170 MB, `/dev/workspace` checked on
> the three profiles, one fresh-context review (no Critical or Important finding).
> **Unconfirmed / found:** no signed-in page, real database rows, Preview or forming candle seen; four Minor review
> items deferred. This machine's `ignore-scripts=true` skips `postinstall`; the worktree is sparse without
> `seed-code/`.

<!-- session 2026-11-30 zoom-bird-eye-view-ui -->

> **Ad-hoc session (2026-11-30), branch `feat/zoom-bird-eye-view-ui` (worktree `.claude/worktrees/zoom-ui`, base
> `7520db6c`; committed and pushed on Davin's OK, no pull request yet): UI of the chart ZOOM profiles `M15 - M5`, `H1 - M15` and `H4 - H1`; details in
> the [handoff](../../../docs/handoffs/2026-11-30-zoom-bird-eye-view-ui.md).**
> **Needs from Davin:** look at the Vercel preview (the Zoom menu needs `CHART_ZOOM_ENABLED=true` there), then
> open and merge the pull request; the plan's `Q1` (`H4` boundary) and `Q5` (depth) before the backend; a native
> read of the new translations.
> **Changed & verified:** sidebar Zoom submenu, view-only toolbar, `(View-Only)` pane labels, the profile
> remembered per browser, `CHART_ZOOM_ENABLED` (set nowhere), sample candles on `/dev/workspace`, 19
> dictionaries; the FREE watermark checked on all three profiles. `tsc`, ESLint and Prettier clean; `test:ci` 651
> suites passed, 6 skipped, 2 failed only for the worktree's missing `node_modules` (73/73 in the main checkout);
> related suites on their own 30 / 560. Browser: PRO, FREE, `en-US`, `th`, `ar`, reload.
> **Unconfirmed / found:** build not run; signed-in pages not opened; the server serves no `H1`/`H4` yet;
> Padlock TF cannot cover the zoomed-out span until each profile passes its own bar counts.
> **Follow-up:** Davin missed real candles, the M5 Overlay and the high-impact news row in the preview. The
> branch changes no data read; `/dev/workspace` now has sample channel, news and containment data and a
> stand-in session, so all draw there. Full Jest in the worktree: 654 suites passed, 6 skipped, 0 failed.
> Unconfirmed: two production screenshots hours apart show the same last candle (the feed may be stale).

<!-- session 2026-11-30 terminal-usp-and-session-banner-i18n -->

> **Ad-hoc session (2026-11-30), branch `fix/terminal-usp-label-and-session-banner-i18n`: the chart toolbar button
> `SSA` is now `USP` ("Ultra Smooth Price") on `/terminal` and `/free`, and the market session banner is
> translated in the 11 languages that showed English.**
> **Needs from Davin:** review and merge the pull request (a merge deploys the monolith on Vercel); a native read
> of the new translations; whether economic event names (MT5 calendar data) should be translated.
> **Changed & verified:** `MtfTopBar.tsx`, `session-status-banner.tsx` (the news label wraps, so the currency is
> never cut off), 19 dictionaries (44 banner strings translated, `charts.indicator.ssa` replaced by
> `charts.indicator.usp`), three test files, one new. Jest 39 suites / 1172 tests (every suite that reads the
> dictionaries or renders these components); `tsc`, ESLint and Prettier clean; the pre-push hook (type check,
> full `jest --bail`) gates the push. Browser: `/dev/workspace` PRO and FREE; the banner measured in 19 locales
> at 1280px with simulated news; tooltips read in `en-US`, `th` and `vi`.
> **Unconfirmed / found:** build not run here; the two pages were not opened signed in; production unchanged until
> the merge. `compulsory-translation-coverage.test.ts` skips all-capital English text, and 15 other multi-word
> labels are still English in some languages.

<!-- session 2026-11-30 money-service-dockerfile-closeout -->

> **Ad-hoc session (2026-11-30), `main` `3db3cea8` ([PR #553](https://github.com/ripper7375/trading-alerts-saas-public/pull/553), merged
> 2026-11-29 17:35Z): `money-service` runs from `money-service/Dockerfile` in production, so all four Railway
> services are on Node 24.22.3 from pinned Dockerfiles; details in the
> [handoff](../../../docs/handoffs/2026-11-29-money-service-dockerfile-pr.md).**
> **Needs from Davin:** merge the docs-only pull request that carries these files; realign computer 1; watch the
> gateway's first closed-bar cycle and the first real `money-service` webhooks; decide draining seconds for the
> other three services; the 2027-01-01 config cutoff.
> **Changed & verified:** `main` fast-forwarded `7fbac9d0` -> `3db3cea8`, unrelated files kept (one uncommitted
> edit in `deploy-stack-d-step3.md` re-applied by a three-way merge); old worktree and branch removed. Railway
> read: `6e30b8d7` SUCCESS, pinned image, healthcheck succeeded, draining variable present; public `/health` 200
> healthy; PR checks 38 of 38 passed. Docs: deploy runbook, infrastructure, waiting-on, handoff.
> **Unconfirmed / found:** no real webhook yet; draining on a redeploy not observed; that uncommitted edit still
> says Railway watch paths are unset, which no longer holds.

<!-- session 2026-11-30 money-service-dockerfile-draft -->

> **Ad-hoc session (2026-11-30), branch `chore/money-service-dockerfile-node-24` (local, **not pushed**):
> `railway-gateway` closed out after [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552)
> (`7fbac9d0`), and the `money-service` Dockerfile drafted and checked locally; details in the
> [handoff](../../../docs/handoffs/2026-11-29-money-service-dockerfile-pr.md).**
> **Needs from Davin:** sign-off before any push of the `money-service` change (payments); the pull request needs
> `security-override`; confirm automatic deploys are off before a merge; before a deploy, the runbook gates,
> including the draining seconds (Railway default `0`); watch the gateway's first closed-bar cycle.
> **Changed & verified:** `main` fast-forwarded to `7fbac9d0`, unrelated files unchanged; old worktree and branch
> removed. Railway read: gateway `bbad6192` SUCCESS, pinned images, healthcheck succeeded. Local: security tests
> 616 passed; `money-service` type check and build passed, 82 suites / 1312 tests; image steps replayed and
> smoke-tested (`/health` healthy, clean stop); `.env` excluded from the build context.
> **Unconfirmed / found:** no Docker here, so the image is proven only by CI after a push; `/health` reports the
> database only; nothing was deployed.

<!-- session 2026-11-29 operation-service-dockerfile-closeout -->

> **Ad-hoc session (2026-11-29), `main` `c86e8091` ([PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550), merged 15:22Z): `operation-service` and its worker run
> from `operation-service/Dockerfile` (Node 24.22.3) in production; pilot closed out; details in the
> [handoff](../../../docs/handoffs/2026-11-29-operation-service-dockerfile-pr.md).**
> **Needs from Davin:** merge the docs-only pull request that carries these files (a merge rebuilds the Vercel
> monolith); realign computer 1; next the `railway-gateway` Dockerfile, then `money-service`, both before the
> 2027-01-01 config cutoff.
> **Changed & verified:** `main` fast-forwarded `f0bf6c70` -> `c86e8091` with no working file rewritten; pilot
> worktree and local branch removed. Railway read: `757879a3` SUCCESS, pinned base image, healthcheck succeeded,
> `/health` 200 database up; worker `6fa87ed6` SUCCESS, pinned image, `[alert-worker] running`, account deletion
> worker enabled; `railway-gateway` skipped, no `money-service` deploy; PR checks 36 passed. Davin reports that the
> live sign-in on production passed. Docs: deploy runbook, infrastructure, waiting-on.
> **Unconfirmed / found:** the dashboard builder still says Railpack (the file overrides it until the cutoff); the
> worker entry in the security inventory waits for the gateway PR.

<!-- session 2026-11-29 operation-service-dockerfile-pr -->

> **Ad-hoc session (2026-11-29), branch `chore/operation-service-dockerfile-node-24` (`405da37a`),
> [PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550) open, **not merged**:
> `operation-service` moves from Nixpacks to a Dockerfile pinned to Node 24.22.3; details in the
> [handoff](../../../docs/handoffs/2026-11-29-operation-service-dockerfile-pr.md).**
> **Needs from Davin:** the gates before the merge (a merge deploys production): all checks green, above all
> `operation-service image` (`main` requires no status check, so GitHub does not enforce it); the dashboard
> gates and healthcheck decision in the
> [runbook](../../../docs/runbooks/railway-services-deploy.md); confirm which services deploy on the merge; then the
> worker. Realign both computers after the merge.
> **Changed & verified:** 18 files, committed from a worktree; `main` and the main checkout did not move. Local:
> security script tests 616 passed, operating-docs check passed, Prettier clean. CI at 15:05 UTC: 4 PENDING, 27 PASS, 1 SKIPPED; `operation-service image` PASS.
> **Unconfirmed / found:** the Linux image is verified only by CI; Git hooks did not run in the worktree (monolith
> pre-push checks left to CI). `money-service` automatic deploy behaviour unconfirmed.

<!-- session 2026-11-29 terminal-chart-ohlcv -->

> **Ad-hoc session (2026-11-29), `main` `1b156784` (`PR #548`, commit `d51c819c`): terminal candlesticks now come
> from `market_data_v6`; details in the
> [Phase 2C handoff](../../../docs/handoffs/2026-11-29-terminal-chart-phase2c-review-and-verify.md) and the
> [plan](../../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md).**
> **Needs from Davin:** the Phase 3 choice for line-touch alerts (3A / 3B / 3C); realign computer 2 to the current
> `main`, which also took the supply-chain [PR #549](https://github.com/ripper7375/trading-alerts-saas-public/pull/549)
> the same day.
> **Changed & verified:** new `GET /api/market-data/ohlcv`, `useOhlcvFeed` / `useOhlcvDbFeed`, scrolled-view hold,
> chart overlay stacking. Before merge: `test:ci` 653 suites / 22,057 tests passed (2 suites / 31 tests skipped),
> `tsc` exit 0, lint 0 errors, build 170 MB (CI 179 MB). After merge: Vercel and Railway statuses success; signed-out
> request to the new route answers `401`. Davin's signed-in smoke test on `/free` and `/terminal` **passed** (M15 and
> M5 over the same span, M5 overlay aligned, `ohlcv` 200, no `localhost:5001` or CSP errors). Phase 2C = PASS.
> **Unconfirmed / found:** not reported in that test: padlock, hidden tab, news lines, view hold with new data (needs
> an open market). Unrelated chat socket errors seen in the console, not investigated. One check had failed on the
> merge commit, the production-migrations one (expected; log not opened). Follow-ups: English error detail on a failed
> load, a possible extra request on an early timer, no OpenAPI entry for the route.

<!-- session 2026-11-28 preview-auth-and-session-id -->

> **Ad-hoc session (2026-11-28), `main` `4c22b6cc` (`PR #543`, commit `2ae91fe0` on top of `8df7591e`): resolved
> Preview PRO-as-FREE sign-in regression and enforced fail-closed `session.user.id` server guarantees; details in
> [handoff](../../../docs/handoffs/2026-11-28-preview-auth-and-session-id.md).**
> **Root cause & DB fix:** Preview logs showed `davintrade-dev-db` missing `User.sessionVersion` (at 29 of 42
> migrations); `callbacks.jwt` failed on lookup and returned a partial token (`tier` downgraded to FREE). Applied 13
> migrations so `davintrade-dev-db` matches `prisma/migrations` at 42/42.
> **Changed & verified:** `lib/auth/auth-options.ts` `callbacks.jwt` now fails closed on lookup error or missing `id`
> (`SIGN_IN_FAILED` / `SESSION_REVOKED`, clears cookie); added `session.user.id` checks across 38 server files (44 call
> sites including 5 `permissions.ts` helpers) and 186 regression tests. Full Jest suite passed (647 suites, 21,629
> tests; 6 suites / 319 tests skipped), `tsc` exit 0, ESLint 0 errors (5 warnings). Production unauthenticated smoke
> test on `davintrade.app` passed; authenticated `davintrade.app` check confirmed `/api/auth/session` includes `id` and
> `tier: "PRO"`, `/dashboard` shows `2/100` PRO, and `/terminal` loads PRO.
> **Needs from Davin / open:** Confirm Vercel Preview `DATABASE_URL` scope vs `davintrade-dev-db`, audit OAuth callback
> sign-in behavior on DB error, keep monitoring `/pro/currency-index` empty-data on production, and review the 7
> role-only admin routes separately. Local main checkout fast-forwarded to `4c22b6cc` and merged worktree removed.

<!-- session 2026-11-28 chart-news-lines -->

> **Ad-hoc session (2026-11-28), `main` `8df7591e` (`PR #542`): shipped upcoming chart news/event vertical lines and
> timeline layout fixes; details in [handoff](../../../docs/handoffs/2026-11-28-chart-news-lines.md).**
> **Changed & verified:** Added `EventVerticalLine` primitive + `eventPlacement` helper (right-margin event clamping,
> past-bar rendering), right margin (12 candles; 36 slots with M5 overlay), `linkTimeScales` TF lock, and Relative
> Strength tooltip alignment. Merged to `main` (`PR #542`) and deployed cleanly to `davintrade.app`.
> **Open / known limits:** `/terminal` live-feed time base & CSP follow-up remains open; `/pro/currency-index` empty
> chart on production queued for read-only investigation. Known chart limits: gold 1h halt alignment, drawing clicks in
> the right margin, and history TF lock when fewer than 1 M15 bar fits.

<!-- session 2026-11-26 mcd0-1-1-0-shadow -->

> **Ad-hoc session (2026-11-26), `main`, `origin/main` = `12f69ed3`: MCD0 1.1.0 (variant A4, ADR-101) and the quieter
> gateway log were committed from a temporary worktree, pushed on Davin's order and deployed to `railway-gateway` and
> Vercel. The same day, on his order and with `ACTIVE_INDICATOR_FROM_GATEWAY` left unset, the M5 active indicator was
> switched to `most_recent` from slot 1795704000 (14:40Z); verified in the database.**
> **Needs from Davin:** (1) **Hard gate:** no build or deploy of `knowledge-service` until `corpus/D2/mcd0.md` states
> the 1.1.0 bounds and is approved. (2) `SYN`/`MCD*` stay `shadow` until `draft-2` and B4. (3) Computer 1: check its
> git against `origin/main`, since moved to `f64698a3` (PR #541, another session; Computer 2's `main` was moved there
> at 22:12 +07, not by this session). (4) The web cutover
> ([runbook](../../../docs/runbooks/deploy-stack-d-step2.md) §7, after the write-key decision) is a separate order.
> **27 Nov:** Davin and the Advisor accepted the switch; Davin made `MARKET_GATEWAY_API_KEY` type Secret in Vercel
> (value unchanged). MCD0 thresholds are not adjusted on the first hour: let `shadow` accumulate over several trading
> days and print `fit_b` beside `fit_a` at the next database check.
> **M5 switch, changed & verified:** Davin turned on 2FA for the admin account, appended a `monolith_` key to the
> gateway's `API_KEYS` (deployment `5352db9b`, 14:16Z; VPS pushes 200, no 401), set `MARKET_GATEWAY_URL` and
> `MARKET_GATEWAY_API_KEY` in Vercel Production (values not read) and ran the guarded command. He then ran the read-only
> check ([output](../../../docs/handoffs/2026-11-26-m5-switch/verify-result-2026-11-26T1543Z.txt), 15:43Z): 12 of 12 pass
> over 13 slots (14:40 to 15:40Z); MCD0 `1.1.0`, `VALID` 13; state `ALL_QUALIFIED` 6, `M5_DEFECT` 7 (all `FIT_B`, from
> 15:10Z; M15 flagged 0); MCD2 and MCD3 `VALID` 6, `CAUTIONARY` 7; SYN `CAUTIONARY` on all 26 rows, zones per profile
> 3 to 2. Gateway log since 14:40Z: the 13 slots written; no ERROR, DEBUG, `Authorized caller` or error-level line.
> ADR-100 and the switch notes are in docs-only commit `fd4e18d5` (27 Nov, pushed to `origin/main`; worktree and
> branch removed, `main` here at that commit; CI 20 check runs, 19 success and the known migration-history failure;
> Vercel success; gateway deploy skipped); this file and waiting-on stay uncommitted, because the archive files
> they link to are not on `origin/main`. There the operating-docs check already fails without that commit (29 issues,
> 23 broken links, `docs/codex` and `docs/agent-collaboration`).
> **Deploy of `12f69ed3`, changed & verified:** 100 files (`git show --stat`;
> [note](../../../docs/handoffs/2026-11-26-mcd0-1-1-0-built-for-review.md)). In the worktree: type-check 0 errors, lint 0
> errors, `test:ci` 643 suites, 21,665 passed, 31 skipped; integration 66; golden 65 tests and 16 of 16 approved; sensor
> kit equal. Pre-push `test:quick`: 21,665 passed. GitHub: 24 check runs, 23 success, 1 failure (migration history, also
> on the parent `7436a2bd`); Vercel status success. Railway deployment `37ecb038` success (12:49 to 12:51Z); the service
> has no `LOG_LEVEL` variable; no `Authorized caller` or DEBUG line after the deploy (present at 12:47Z); slots 12:50
> (old build), 12:55 and 13:00 (new build) all written. Main checkout moved with `git reset --mixed`, no stash: the
> files then listed as uncommitted were hashed before and after; this session changed only two Advisor replies
> (Prettier). `.gitignore` 2 local lines and the runbook's 6 guardrail lines kept. Temporary worktree and branch removed.
> **Unconfirmed / found:** (1) Gateway tests and the Next.js build were not run locally; CI ran them, green.
> (2) `railway-gateway` watch path is `/railway-gateway/**`, so the runbook guardrail line saying watch paths are unset
> is stale. (3) The MCD0 M5 flag rate of the first hour (7 of 13) is too little to compare with the 10 to 25% target;
> the `FIT_B` value itself was not printed. The web chart overlay (flag off) and the VPS renderer images were not
> checked against the new setting. (4) `davintrade-node-issue-and-git-sync-bw-2-machines/INPUTS-from-computer-2.md` was
> written by another process during the sync (untracked, not touched). (5) Railway `prisma-migration` failure is the
> known item.

<!-- session 2026-11-23 dlocal-not-live -->

> **Ad-hoc session (2026-11-23), docs only, branch `claude/vigilant-yonath-184cdc` (cut from `origin/main` `9ed619b9`),
> one local commit, not pushed: the notes were corrected after Davin showed that dLocal declined to open a production
> account for DavinTrade (its reply of Tue 27 Oct 2026: the industry is in its restricted business categories). dLocal
> is therefore not live, never will be, and is to be retired (Davin's plan, no order yet); DavinTrade itself has not
> launched, so no user is affected and the checkout was left as it is. The session began as an explanation of the 415
> watch on the Brotli guard and found that this watch had been waiting for a dLocal delivery that cannot come. Davin
> then decided to keep the 415 half of the Node.js item as a launch-day check, closed on the first real delivery to
> `money-service` after launch and not on the e2e spec.**
> **Needs from Davin:** (1) The retirement order (with the Advisor): how the ten countries (IN, NG, PK, VN, ID, TH, ZA,
> TR, AE, BR) pay afterwards (Stripe in USD only?), the fate of the 3-day trial and "Renew now" (dLocal only), the
> `DLOCAL_*` variables on Vercel and Railway, the webhook in dLocal's sandbox dashboard, and the wording that names
> dLocal. (2) Push and merge of this commit when he chooses (docs only, one PR); the main checkout holds uncommitted
> edits to this file and to `waiting-on.md` (entry of 2026-11-23 above, item 1), so syncing needs the same care. (3)
> Optional: the Vercel Production values of `MIGRATE_WRITE_APIS_MONEY_DLOCAL` and `DLOCAL_API_KEY` (names only; the
> Vercel connector answered 403, so they were not read); harmless until launch.
> **Changed & verified:** [waiting-on](../waiting-on.md): a new first item (the dLocal status, what is void, what the
> order must decide, what was read), `updated_at`, and pointers on the Security follow-up item (a), the Node.js and
> Brotli item and Manage Subscription S4. This file: a bullet under "Where the project stands" and this entry; the
> oldest entry (`2026-11-22 next-16-4-6-bump-prepared`) moved verbatim to `history/2026-11-sessions.md`, with its row at
> the top of the November table of `history/index.md`. `.claude/architecture/microservices-cutover.md` ("CUT-OVER" means
> routing; a status note) and `infrastructure.md` (one bullet). `docs/runbooks/railway-services-deploy.md` (the payments
> line of A.6 and B.4), `docs/DLOCAL-INTEGRATION-SUMMARY.md` and `docs/policies/07-dlocal-integration-rules.md` (status
> banners), `docs/secret-matrix.md` (a status line under "Payments — dLocal"), `money-service/.env.example` (a
> three-line comment). Checked: 11 files, 51 insertions and 17 deletions (`git diff --stat`); a dry run first, every
> anchor matched exactly once; the working copies are still CRLF only (0 lone LF in all 11); Prettier 3.6.2 `--check`
> clean on the 10 Markdown files (`.env.example` is not a Prettier type, and only comment lines changed there); every
> relative link added resolves; the rotated entry is byte-identical to the one removed (4,109 characters, one copy in
> `history/2026-11-sessions.md`); this file holds 2 entries and 152 lines; the index row is 208 of the 212 characters of
> its column; no IP address, credentialed URL or proxy host:port in the added lines. Not run: lint, tests, build (no
> code changed).
> **Unconfirmed / found:** (1) Read, not run: `/checkout` still offers dLocal to every visitor
> (`components/payments/payment-provider-choice.tsx`); with `MIGRATE_WRITE_APIS_MONEY_DLOCAL=true` a click reaches
> `money-service` (503 without `DLOCAL_API_KEY`, per [infrastructure](../../architecture/infrastructure.md)), with the flag
> off the monolith's `createPayment` returns a mock sandbox URL when the key is empty, in any environment
> (`lib/dlocal/dlocal-payment.service.ts`, line 92). Nothing was changed there (Davin: no user exists yet). (2) The
> guard's e2e spec was read, not run (this worktree has no `node_modules`); the guard answers 415 only for a
> `Content-Encoding` list that contains `br`. (3) Not touched, on purpose: the historical reports and hand-offs, the 80
> migration orders, the other 13 policy documents that name dLocal, all code and tests, the generated API files and every
> user-facing text that names dLocal; they belong to the retirement order. (4) The first answer of this session called
> dLocal recently switched to real use, a misreading of "CUT-OVER" that the notes themselves invited; the status note in
> `microservices-cutover.md` is the fix. (5) Stripe: the live account has one webhook endpoint, the monolith's
> `/api/webhooks/stripe` (read through the Stripe connector in an earlier session on 2026-11-23), so `money-service`'s
> Stripe webhook route has only seen a non-live sender.

<!-- session 2026-11-23 bundle-size-monitor -->

> **Ad-hoc session (2026-11-23), `main`, `origin/main` now `34c7802b`: why the Bundle Size Monitor sat at 546 of 550 MB,
> and the two fixes Davin chose ("A + B"). Both PRs were merged from this session on his explicit yes, with merge
> commits and without auto-merge (GitHub shows `ripper7375` as the merger because `gh` here is his login): [PR
> #537](https://github.com/ripper7375/trading-alerts-saas-public/pull/537) (merge `6d5796be`, 2026-11-23 07:24Z: both
> bundle checks measure the shipped output) and [PR
> #536](https://github.com/ripper7375/trading-alerts-saas-public/pull/536) (merge `34c7802b`, 07:25Z: the refusal
> replies read a 21 KB catalog instead of 19 dictionaries, and a guard test covers every route handler). First runs on
> `main`: 241 MB, then 179 MB. These notes went out as a separate docs PR.**
> **Needs from Davin:** (1) Syncing the main checkout: it is 4 commits behind `origin/main` and holds an uncommitted
> edit to this file (the Stage B3 bullet), so once this docs PR is merged `git reset --keep` and `git merge --ff-only`
> stop on this file until that edit is committed or set aside (route:
> [environment-gotchas](../architecture/environment-gotchas.md), "Thousands of phantom `M` entries"); its pending edit
> to `waiting-on.md` is not touched by the PR. (2) Optional, no deadline: whether Vercel should stop writing server
> source maps (`serverSourceMaps: false`, about 89 MB) and Turbopack's build cache (`turbopackFileSystemCacheForBuild:
false`, about 288 MB). `.next` would fall from 466 MB to roughly 90 MB, but Vercel would lose its warm build cache and
> the maps. Not done.
> **Changed & verified:** [PR #537](https://github.com/ripper7375/trading-alerts-saas-public/pull/537):
> `.github/workflows/bundle-monitor.yml` and the `build-check` job of `.github/workflows/tests.yml` (job names
> unchanged): `BUNDLE_SIZE` is `du -sm --exclude=.next/cache .next/` (anchored: `--exclude=cache` would also drop a
> route folder named `cache`); the cache and the whole `.next` are printed and exported (`cache_size`, `total_size`);
> ladder good under 200, acceptable under 250, warning under 275, critical up to 300, panic above 300 (fails). The old
> ladder (370, 450, 500, 550) would never fire on the shipped figure, and the PR comment table printed 340, 370, 450,
> 500 beside a step that used 370, 450, 500, 550. Checked: both `Check bundle size` scripts under `bash -e` with a `du`
> stub at 150, 199, 200, 249, 250, 274, 275, 300, 301 and 546 MB and with no cache folder (24 cases as expected), the
> `github-script` body evaluated with Node against a fake `github`, and the real scripts with GNU `du` on a real build
> (170 MB locally, about 178 on the runner, status good). [PR
> #536](https://github.com/ripper7375/trading-alerts-saas-public/pull/536) (one commit, `eba58c90`, nine files): NEW
> `lib/i18n/intake-refusal-messages.json` (10 keys x 19 locales, generated), NEW
> `scripts/i18n/generate-intake-refusal-messages.cjs` (`--check` exits 1 when stale), `lib/intake/server/reply.ts` reads
> the catalog with the fallbacks it had (an unknown locale reads `en-GB`; a gap or an empty text falls back to the
> registry English), NEW `__tests__/lib/i18n/intake-refusal-messages.test.ts` (5 tests: in sync with the generator, 19
> locales with exactly the registry's keys, equal to the dictionary text, English locales equal to the registry, under
> 40 KB), NEW `__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts` (5 tests, about 1.2 s: it walks the imports
> of the 153 route handlers and `middleware.ts`, skips type-only imports and `'use client'` modules, and prints the
> chain; with the old `reply.ts` it flags exactly `/api/chat/message`, `/api/chat/state`, `/api/chat/threads`,
> `/api/chat/threads/[id]`, `/api/intake` and `/api/intake/instant`), `reply-fallback.test.ts` (+2 tests),
> `boundaries.test.ts` (allow-list entry), a comment in `lib/i18n/get-dictionary.ts` and a paragraph in
> `.claude/rules/i18n-compliance.md`. `npx tsc --noEmit` exit 0; `npm run lint` exit 0 (0 errors, the 5 baseline
> warnings); prettier clean; `npm run build` exit 0 (189 static pages); `npm run test:ci` exit 0: 643 suites passed (2
> skipped), 21,665 tests passed (31 skipped), against 641 and 21,653 before. Sizes from local builds in CI order
> (Next.js 16.4.6, pnpm 10.34.9, Node 24; counted in 4 KB blocks like Linux `du`, which read 544.5 MB where CI read
> 546): whole `.next` 544.5 to 464.5 MB, without `.next/cache` 238.7 to 176.9, `.next/cache` 305.7 to 287.6, chunks used
> only by the six AI routes 68.1 to 6.1. Read from the job logs of the push runs on `main`: `6d5796be` 241 MB without
> the cache (cache 306, whole 546: acceptable), `34c7802b` 179 MB (cache 288, whole 466: good). PR #537 had 27 checks
> and PR #536 had 28, all green when merged; the Vercel status of both merge commits is `success`.
> **Unconfirmed / found:** (1) Cause and history: the checks read `du -sm .next/`, which includes `.next/cache`
> (Turbopack's build cache, on by default for `next build` since Next.js 16.3, never read on a fresh runner, not
> shipped): 306 of the 546 MB on 2026-11-23, beside 121 MB of server `.js.map` files (listed in no `.nft.json`) and 82
> MB of server JS. The 411 MB of 2026-10-13 was itself a low (Next.js 16.4.0, 2026-10-10, cut the cache by about 96 MB).
> The two jumps are direct pushes to `main`, not PRs: `25e68390` (build step 6 part 5, the intake routes, +50 MB) and
> `a48cb2a3` (step 7 part 7, the chat routes, +61 MB); Turbopack gave each group of route handlers that reached
> `get-dictionary.ts` its own 7.8 MB chunk and 7.7 MB source map (four copies, 62 MB) while the pages share one. (2) A
> 20th language: the catalog grows by about 1 KB and the tests fail until the generator is run; the pages add about 2.0
> MB per language to the monitored figure (one shared chunk: 1.6 MB in `.next/server` with maps, 0.4 in `.next/static`).
> The multiplication only returns if a route handler reaches `get-dictionary` again, which the guard catches; its one
> limit is an `import()` built from a template string, which it cannot follow (the monitor is the backstop). (3) Railway
> `prisma-migration` shows `failure` ("Deployment failed") on both merge commits, as on every merge commit read back to
> `fe9bb56c` (2026-11-21): the known item in [waiting-on](./waiting-on.md) (the Node.js security release entry, item 3,
> tracked since 2026-10-31), not caused by these PRs (no schema, no migration); `railway-gateway`, `pgbouncer` and
> `operation-service` show `success`. (4) Vercel was read only through the GitHub statuses (the Vercel connector
> answered 403 at the team scope; authorizing it is Davin's call and was not asked), not from the dashboard, and the
> refusal replies were not tried in production (`reply.test.ts` compares all 19 locales x 10 refusal codes with the
> dictionaries). (5) Found in passing and fixed in this docs PR: `.github/workflows/README.md` still described the
> `build-check` job as "Bundle size validation (<100MB)". The full measurement tables and scripts stayed in this
> session's scratch notes, outside the repository; the two PR descriptions carry the numbers.

<!-- session 2026-11-22 next-16-4-6-bump-prepared -->

> **Ad-hoc session (2026-11-22), branch `chore/next-16-4-6` (cut from `origin/main` `45381630`): Next.js 16.4.5 to 16.4.6 MERGED as [PR #532](https://github.com/ripper7375/trading-alerts-saas-public/pull/532) (merge commit `7c72e57e`, 2026-11-22 14:29Z) after 28 of 28 green checks. The notes of 2026-11-08 to 2026-11-21, the two hand-offs they link to and the corrected Brotli guard status went out in the docs PR of the same day.**
> **Needs from Davin:** None. Davin signed in on production with Google and with the email form after the Vercel deployment of the merge (reported in chat on 2026-11-22): both worked, so the previous Vercel deployment was not needed as a rollback.
> **Changed & verified:** `package.json`: six lines (`next`, `@next/bundle-analyzer`, `@next/swc-win32-x64-msvc`, `eslint-config-next`, and `pnpm.overrides` `next` and `@next/swc-win32-x64-msvc`) from 16.4.5 to 16.4.6. `pnpm-lock.yaml` regenerated with pnpm 10.34.9: 70 lines out, 70 in, 13 packages (`next`, `eslint-config-next`, `@next/bundle-analyzer`, `@next/env`, `@next/eslint-plugin-next`, 8 `@next/swc-*`); the integrity of four of them equals `npm view dist.integrity`. `npx tsc --noEmit` exit 0 (93 s); `npm run lint` exit 0, 0 errors and 5 warnings (the known baseline); `npm run build` exit 0 (`SKIP_ENV_VALIDATION=true`, compiled in 3.0 min; 176 "Failed to get server session: Dynamic server usage" lines against 172 in the October note, the same known noise); `npm run test:ci` exit 0, 641 of 643 suites passed (2 skipped), 21,653 tests passed (31 skipped); the audit gate `scripts/security/audit-diff-gate.mjs` PASS in full mode and in diff mode against `origin/main` (high=0 critical=0, 13 packages changed), its 19 unit tests pass. `next-env.d.ts` was restored after the build. PR #532 ran 28 checks, all green when it was merged with a merge commit (`7c72e57e`, 2026-11-22 14:29Z); on that merge Railway showed "No deployment needed - watched paths not modified" for `operation-service`, `railway-gateway` and `pgbouncer`.
> **Unconfirmed / found:** (1) the work began from a news item about the Next.js image optimizer; a first read of the local `main`, 42 commits behind `origin/main`, wrongly called 16.4.1 vulnerable, while `origin/main` already had 16.4.5 and sharp 0.35.5 and its latest production deployment (`c00000d3`) had succeeded; the main checkout, 42 commits behind then (58 by the evening), was moved to `origin/main` with `git reset --keep` the same night; the old `main` is the branch `backup/main-before-sync-2026-11-22` and the pending work was untouched. (2) The 16.4.6 release notes are backports only (route handler responses are compressed automatically, Turbopack GC fixes, a Tailwind pin in `create-next-app`); compression is wired in `next/dist/server/lib/router-server.js` (`next start`), which Vercel does not run, and the one production stream (`lib/reply/server/stream.ts`: NDJSON, `Cache-Control: no-store`, no `no-transform`) was not tried under `next start`; on the Vercel preview the NextAuth route handlers (`/api/auth/providers`, `/api/auth/csrf`, `/api/auth/signin/google`) answered correctly up to the redirect to Google, so JSON route-handler responses survived 16.4.6 there. (3) The Vercel preview of the PR deployed, but signing in with Google ended on Google's page "Error 400: redirect_uri_mismatch" (Davin tried it): Google's allow-list holds no `*.vercel.app` host, so no preview can finish an OAuth sign-in. This is not a regression, and the callback leg and the session were then tested on production by Davin after the merge: Google and email sign-in both worked. The Vercel deployment of the merge was read only from GitHub statuses (Vercel production deployment of the merge: success at 14:32Z), not from the dashboard. (4) Plain `pnpm` in this worktree resolved to 10.34.9 (the repo pins `packageManager: pnpm@10.34.9` since PR #523; the global one is 12.15.0), so the "never use the global pnpm 12.15" warnings in `environment-gotchas.md` and in the ESLint 10 plan may be out of date; not changed here.

<!-- session 2026-11-20 security-pipeline-review -->

> **Ad-hoc sessions (2026-11-20 and 2026-11-21), local `main` at `c8a5956e`, `origin/main` now `fccced7c` (after [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520)): a read-only feasibility review of the Advisor's security monitoring blueprint, the advisory that failed the blocking audit gate, three PRs, a read-only PgBouncer image study, six more PRs from clean worktrees off `origin/main` (on Davin's order of 2026-11-21), then a read-only check of Davin's merges and deploys, [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520) (Dependabot triage, from a clean worktree; merged and run by Davin) and these notes. All nine PRs merged and deployed by Davin; no push to `main`, nothing merged or deployed by the Executor; the main checkout's WIP untouched.**
> **Needs from Davin:** (a) runbook B.4 for `money-service`: watch the next one or two real Stripe and dLocal webhook deliveries (2xx, no 5xx); (b) `pgbouncer`: the throwaway `verify-1-3b` grant-check service was not run (`pgbouncer.ini`, `entrypoint.sh`, `PGBOUNCER_USERLIST_B64` and the Postgres roles are unchanged, so it is optional), and PgBouncer 1.26.x stays a separate decision; (c) the Node patch on Railway is still unread (the `money-service` Railpack build log shows only `nodejs_24`), likewise Vercel and the chat VPS; (d) `Check Production Migration Status` fails on `main` only because `20261114000000_add_trendline_context_tables` (Stack D) is not applied to production; (e) the services' 6 high findings that need major upgrades (OpenTelemetry 0.x, `zod`): later, dedicated; (f) the local `main` checkout is still at `c8a5956e` (20 commits behind `origin/main`) with Davin's uncommitted WIP; sync when Davin chooses, minding the 3 chat VPS doc files that [PR #515](https://github.com/ripper7375/trading-alerts-saas-public/pull/515) merged and that also exist here as local copies; (g) the security-pipeline blueprint update (Advisor) is deferred; (h) Dependabot noise: cleared on 2026-11-21 (5,498 → 90 open alerts, all live; see the Dependabot triage item). Step-by-step checklist for (a), (d) and (f): [post-security follow-up checklist](../../../docs/handoffs/2026-11-21-post-security-followup-checklist.md). (i) Pass the review to the Advisor: `davintrade-security-monitoring-pipeline/CLAUDE-CODE-FEASIBILITY-AND-SUITABILITY-REVIEW.md`. (j) On the next chat VPS snapshot restore: the 3-in-1 rebuild of `davintrade-webchat-stack/POST-SNAPSHOT-CHAT-VPS-REBUILD-RUNBOOK.md` before traffic or a new snapshot, and re-add the `chat-api` DNS record.
> **Changed & verified:** 2026-11-20: [PR #512](https://github.com/ripper7375/trading-alerts-saas-public/pull/512) (one `pnpm.overrides` line and 9 lockfile lines), [PR #511](https://github.com/ripper7375/trading-alerts-saas-public/pull/511) (`.gitignore`) and [PR #513](https://github.com/ripper7375/trading-alerts-saas-public/pull/513) (chat-server lockfile, `npm audit --omit=dev` 0 vulnerabilities), all merged. 2026-11-21, each from its own worktree, each pushed through the pre-push hook (type-check; 641 suites, 21,653 tests passed): [PR #514](https://github.com/ripper7375/trading-alerts-saas-public/pull/514) `infra/pgbouncer/Dockerfile` only; local Docker test of an LF export: build 0, Alpine 3.24.4, `PgBouncer 1.25.2`, SCRAM login through the pooler with TLS to a local Postgres 16, wrong password refused, `docker stop` with an idle client 0 s (SIGINT), SIGTERM control still running after 10 s; all throwaway containers removed. [PR #515](https://github.com/ripper7375/trading-alerts-saas-public/pull/515) the three runbooks (Rule 9 scan clean, links resolve, cited commits on `main`). [PR #516](https://github.com/ripper7375/trading-alerts-saas-public/pull/516) `dependencies-security.yml` (upload step removed, report deleted after its count; `yaml.safe_load` passes; no other workflow uploads a security report). [PR #517](https://github.com/ripper7375/trading-alerts-saas-public/pull/517): `npm ci`, `tsc`, `build` 0 in both; operation-service tests 960 passed; railway-gateway 2,827 passed and the 5 known CRLF source-text failures, e2e 162 of 162, `check:sensor-kit` 0; `npm audit --omit=dev --audit-level=high`: gateway 0, operation-service 1 (OpenTelemetry 0.x and `zod` only). [PR #518](https://github.com/ripper7375/trading-alerts-saas-public/pull/518): `npm ci`, `tsc`, `build` 0; tests 1,311 of 1,312 (the `prisma.shutdown` flake, 2 of 2 `--runInBand`); audit 1 (same 6). [PR #519](https://github.com/ripper7375/trading-alerts-saas-public/pull/519): `pnpm@10 install --no-frozen-lockfile` 0 (72 min; lockfile: the `next` family moves and 10 older duplicates go, nothing new), `pnpm@10 audit --prod --audit-level=high` 0 and `--audit-level=moderate` 0 (only the 3 accepted ignores), `prisma:generate` 0, `type-check` 0, `lint` 0 (5 warnings, the same 5 as on 16.4.1), `next build` 0 with `CLAUDECODE` unset (Next.js 16.4.5, 189 pages). Also `.claude/architecture/infrastructure.md` (services' Watch Paths, the PgBouncer row, the paused chat VPS) and these notes, local only. **Post-merge check (2026-11-21, read-only):** `gh pr view`: #511 to #519 MERGED; `git ls-remote`: `origin/main` = `2466c598`. CI on `2466c598`: Dependencies Security Scan, NestJS Services CI, Next.js CI (Progressive), Tests, Security Checks and Bundle Size Monitor success; the blocking production audit gate passed (only the accepted ignores), Bandit 0 issues and the run uploaded 0 artifacts; Check Production Migration Status failure, its log naming only `20261114000000_add_trendline_context_tables` as not applied. Commit statuses: Vercel success; Railway `pgbouncer` and `money-service` success, `operation-service` and `railway-gateway` skipped by Watch Paths; `prisma-migration` failure. GitHub API: `vulnerability-alerts` 204, `private-vulnerability-reporting` enabled, `automated-security-fixes` disabled. DNS: `chat-api.davintrade.app` NXDOMAIN on GoDaddy's name server, 1.1.1.1 and 8.8.8.8. HTTP: `www` 200 (apex 308 → `www`); `operation-service` `/health` healthy (database up); `railway-gateway` `/api/v1/health` healthy (redis, queue, database up); `money-service` `/health` healthy (database up). Railway (read-only): `pgbouncer` source `main`, Root Directory and Watch Paths as above, no domains, no TCP proxies; deployments `aa2a8cab` (`pgbouncer`, build log: `alpine:3.24`, `pgbouncer (1.25.2-r0)`), `4d991c9f` (`money-service`, `2466c598`, after `pgbouncer`), `b03535e4` and `50dc4572` ([PR #517](https://github.com/ripper7375/trading-alerts-saas-public/pull/517)) all SUCCESS. `f9255241` (RiseWorks 410) is on `main`. **Dependabot triage (2026-11-21):** [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520) from worktree `chore/dependabot-triage-nonprod` off `2466c598`: `node --test 'scripts/security/*.test.mjs'` 26 of 26, Prettier 0, `eslint --no-ignore` 0, `yaml.safe_load` 0, read-only dry run 0 (5,498 scanned, 5,408 matched, 90 live), pre-push 641 suites / 21,653 tests. Post-merge, read-only: `git ls-remote` `main` = `fccced7c`; PR #520 MERGED 01:27:22Z; secret listed (created 01:46:28Z); runs `44852780459` and `44860803222` success with the counts above (read from their logs); open-alert API: 90, 0 under the non-production prefixes; dismissed as `not_used`: 5,408; workflow `active`. CI on `fccced7c`: Next.js CI, Tests, Security Checks, Bundle Size Monitor success; Check Production Migration Status and the Railway `prisma-migration` status failure (log: only `20261114000000_add_trendline_context_tables` not applied); Railway services "No deployment needed".
> **Unconfirmed / found:** `pnpm` 10 (CI) and 12 (this machine) disagree on the production closure and on reading `pnpm.auditConfig.ignoreGhsas`. Worktree checkouts took about 13 minutes each and a root install 40 to 72 minutes, so the five PRs that change no root dependency ran their pre-push hook against the main checkout's `node_modules` through a directory junction (its Prisma schema and `packages/types` equal `origin/main` apart from line endings); the junctions were removed before the worktrees. One hook run stopped once on a 30 s timeout in `lazy-charts.test.tsx` while other test runs loaded the machine; alone it passed 2 of 2 and the pushes were then run one at a time. TLS downloads failed intermittently on this machine (`ERR_SSL_CIPHER_OPERATION_FAILED`, Docker `bad record MAC`); retries succeeded. `infra/pgbouncer/entrypoint.sh` is CRLF in a Windows checkout and the image then fails to start (`exec /entrypoint.sh: no such file`); Railway builds from GitHub (LF), so only local builds are affected. `main`'s Railway `prisma-migration` status and the Check Production Migration Status workflow both still fail on `2466c598`; the workflow log names only the unapplied Stack D migration `20261114000000_add_trendline_context_tables` (the Railway status itself was not opened). Not tested by the Executor: `prisma migrate` with the overrides; the deploys themselves (Davin's report, cross-checked through Railway, GitHub and the public endpoints); the pgbouncer and money-service runtime logs Davin quoted (SIGTERM fast exit, `money_svc` TLSv1.3) were not re-read.

<!-- session 2026-11-12 node-nov-release-brotli-guard -->

> **Ad-hoc session (2026-11-12), `main`: the guard is committed as `e6fd6494` (code only). Status on 2026-11-22, read from GitHub: it is in `origin/main`, pushed in the batched push of 2026-11-17 (about 18:29Z) and built that day (the first production deployment that contains it is `7e3fff8c`, 18:32Z: Vercel, `railway-gateway` and `operation-service` succeeded within three minutes, and `money-service`, deployed by hand, succeeded at 23:56Z); these notes are committed too; the `node -v` of the builds and the 415 watch of runbook B.4 are still NOT verified, and the lists below predate the push. As written on 2026-11-12: committed locally, NOT pushed and not deployed, held by Davin's decision for the one batched push of `main`. (A copy on top of `origin/main`, the local branch `claude/brotli-request-body-guard` at `f44c0bc7`, was built for a separate push and removed again when he decided against it.) The two Node.js security releases (2026-10-21: 22.23.4 / 24.22.1 / 26.12.1; 2026-11-11: 22.23.5 / 24.22.3 / 26.13.1; 25 distinct CVEs) were checked against the repository, and a guard that refuses Brotli request bodies was added to `money-service`, `operation-service` and `railway-gateway`.**
> **Needs from Davin:** (1) the one batched push of `main`, when he chooses (he decided on 2026-11-12 against a separate push of the guard). It carries four other local commits plus `e6fd6494`, and a push redeploys Vercel, `railway-gateway` and `operation-service`; `money-service` has auto-deploy off (as noted on 2026-10-31, to be re-checked in Railway), so it is deployed by hand, last, with the sign-off and the webhook watch of Railway runbook A.6 and B.4 (no 415 on `webhooks/dlocal`, `webhooks/riseworks`, `webhooks/stripe`). The pre-push hook (`jest --bail` over the whole monolith) stops today at the untracked `__tests__/api/chat/worker-limits.test.ts` of the pending chat-worker work, not at anything the guard touches (the monolith suite does not run the services' files), so that work has to be green by then, or he skips the hook for that push himself; (2) read `node -v` in the latest build log of every Railway service: it must be at least **24.22.3** (24.22.1 only covers October); the repository cannot force the patch under Nixpacks, so a lower patch means Railpack with `RAILPACK_NODE_VERSION` or a pinned Dockerfile (his deploy-tooling call); (3) rebuild the chat stack with `docker compose build --pull --no-cache` and `up -d --force-recreate`, then `docker compose exec chat_server node -v` must show at least v22.23.5, or move its two Dockerfiles to `node:24` (Step 10); (4) the developer machine runs v24.22.1 and needs 24.22.3 (`nvm install 24.22.3`); (5) the gitignored checklist (`davintrade-pre-launch-security-check-lists/`, Phase 3 step 3, 6.1 and 6.2) was brought to the November floors on 2026-11-12 at Davin's word, and none of its items is ticked; (6) the guard refuses Brotli only: body-parser 2.4.0 also decodes zstd on Node 22.15 and later, which no advisory names; adding `'zstd'` to `REFUSED_CODINGS` is one word if he wants it. (7) the hand-off order for the next Agent, nothing before his word (status on 2026-11-22: the notes commit, the two hand-offs they link to and this correction went out in the docs PR of the same day; the batched push of `main` itself was done on 2026-11-17): ONE `docs(state)` commit of these notes together with the Terminal B notes, by explicit path, of six paths (`.claude/state/current-state.md`, `.claude/state/waiting-on.md`, `.claude/state/history/2026-10-sessions.md`, `.claude/state/history/index.md`, `.claude/state/history/2026-11-sessions.md`, `.claude/architecture/infrastructure.md`), never one of them alone, and with the Terminal B hand-off they link to (`docs/handoffs/2026-11-10-stack-d-b3-terminal-b-standby-prep.md`, still untracked) in the same push; then rewrite every "committed locally" and "not committed" in this entry, in the bullet above and in the waiting-on item to the real status; then the batched push of `main`, only when the pre-push hook is green (today it is not, because of the untracked chat-worker test) or he skips it himself; after it the Railway `node -v` reading, `money-service` by hand and last, and the 415 watch on its three webhook routes; at the end move the item to `history/resolved-waiting-on.md`. The same list as a checklist, with the cautions, is in `.claude/state/active-tasks.md` (gitignored, this checkout) under "Carried over from the 2026-11-12 session".
> **Changed & verified:** NEW `src/common/middleware/reject-brotli-request-body.middleware.ts` in each of the three services (415 on any `Content-Encoding` list that contains `br`, case-insensitive, before the body parsers; gzip and deflate untouched) and one `app.use(rejectBrotliRequestBody)` after `app.use(compression())` in each `src/main.ts` (it must be `app.use()` before `listen()`: declared in a module it runs after the parsers). Specs: NEW `src/common/middleware/reject-brotli-request-body.middleware.e2e.spec.ts` (`money-service`, `operation-service`: 26 tests each) and `test/reject-brotli-request-body.spec.ts` (`railway-gateway`: 24 tests) plus two wiring tests in `test/main-wiring.spec.ts` (that file reads `main.ts`, because `main.ts` bootstraps on import). The specs run a real Nest app with its real body-parser and assert on `zlib.createBrotliDecompress` itself: not called with the guard, called once without it (control), called once when the guard is declared in a module (its 415 comes too late). Also `.claude/architecture/infrastructure.md` (the Node patch floor), `.claude/state/waiting-on.md` (one open item) and this entry with its rotation. Evidence: `npx tsc --noEmit` exit 0 in all three; full suites: money-service 81 of 82 suites and 1,311 of 1,312 tests passed; operation-service 69 of 71 suites passed (1 skipped, as before) and 959 of 968 tests (8 skipped); in both, the one failure is `prisma.shutdown.spec.ts` timing out under the parallel run (the documented flake, L24), and it passes alone (2 of 2 and 3 of 3); railway-gateway unit run: 2,813 passed, 396 skipped, 15 failed, and rerun alone 10 of the 15 pass (load) while 5 still fail: 3 in `sensors-synthesis-rows.spec.ts`, 1 in `sensors-disabled-consumes-nothing.spec.ts` and 1 in `sensors-replay.spec.ts`, which match a literal newline in files that are CRLF on disk here (`git ls-files --eol`: `i/lf w/crlf`) and read nothing this change touched; gateway e2e 156 of 156; mutation check (an empty refused set, case-sensitive matching, substring matching, and the `app.use` line removed from each `main.ts`) fails 10, 3, 3, 1, 1 and 1 tests, and every file was restored byte-exact; Prettier clean (`--check --end-of-line auto`); the new files are LF on disk, and the commit hook's `prettier --write` has since rewritten the four edited files (the three `main.ts` and `main-wiring.spec.ts`) from CRLF to LF on disk, content unchanged. Committed by explicit path as `e6fd6494` (10 files, lint-staged passed); the other 8,915 `git status` entries and the content hashes of 36 other pending files were identical before and after. A trial push of a separate branch was stopped by the pre-push hook (type-check passed; `jest --bail` stopped at the untracked chat-worker test) and nothing was pushed.
> **Unconfirmed / found:** not read from any dashboard or log: the Node patch level on Railway, Vercel and the chat VPS. The other 24 CVEs of the two releases have no use in the code: no `http2`, TLS server, Permission Model, `dns.resolve*()`, snapshot, `ZipFile` or `zlib.params()` in `app`, `lib`, `config`, `scripts`, `src`, `packages`, the three services or the chat stack (git grep); the three TLS hostname flaws need a TLS connection to an IP address, which no code makes; `undici` 6.29.1 (through `@vercel/blob`) already carries the 6.x fixes of GHSA-xjj6-f33q-929c and GHSA-4qv8-2p9j-2685, and the three cache-interceptor advisories were not opened. A rejected request is answered before Nest's correlation-id and logging middleware, so its 415 has no `x-correlation-id` and is not in the structured logs (Railway's HTTP logs show it). No sender of `Content-Encoding` exists in the repository (app, scripts, the three services, the VPS pipeline); a webhook provider's own behaviour could not be checked. Python and OS CA stores (the eMudhra item of the October release) were not checked. `current-state.md` held two entries before this one; the oldest (the pgAdmin exposure check of 2026-11-08) was rotated into `history/2026-11-sessions.md`.

<!-- session 2026-11-10 terminal-b-hot-standby-prep -->

> **Ad-hoc session (2026-11-10), `main`: tooling, tests and runbooks to build MT5 Terminal B (hot standby) beside the live terminal during Stage B3, to rehearse the frozen baseline on it and to rehearse the promote safely. Repository work, plus the VPS steps Davin ran on 2026-11-14 (the Executor ran nothing there); nothing committed or pushed.**
> **Needs from Davin:** (1) the VPS side, which the Executor does not do: copy `active-standby-terminal-operation-for-admin/` to the VPS and follow `OPERATIONAL_RUNBOOK_EN.md` / `_TH.md` §9 (read-only checks first, put the calendar exporter back on A (§7, Issue 3), build B as a portable terminal from A's program files and AppData data folder (A is not portable) on a weekend or the daily break, verify, watchdog log-only) and report the verifier output for A and B; (2) the rehearsal timing: a dry rehearsal (tool, NSSM swap, rollback) is safe in the B3 window only while XAUUSD is closed and only if the collector is back on A before the open (next window: Sat 14 Nov 04:59 to Mon 16 Nov 06:01 Bangkok; on that first weekend B cannot pass the export check because its symbol specs need live quotes, so the tool would ask for FORCE; agreed with Davin on 2026-11-11: no dry rehearsal that weekend, wait for a later closed window after B has run through a market session, runbook 10.4 step 1); a live rehearsal (Stage B5) waits for B3 and B4 and for **Decision 1** (how RETUNING ends), still open in `waiting-on.md`; (3) the prompt's commits `cb980960` and `6f7b58a3` are not in this checkout's git (HEAD `abdb6480`): check the two clones before committing; (4) nothing is staged: commit by explicit path when Davin wants, after reading `git diff` of the `.claude` files, which already differed from HEAD (synced); (5) the watchdog webhook URL goes on the VPS service only. Full list: [hand-off](../../../docs/handoffs/2026-11-10-stack-d-b3-terminal-b-standby-prep.md).
> **Agreed with Davin (2026-11-11, chat), the weekend plan from Sat 14 Nov 04:59 Bangkok while XAUUSD is closed:** (a) the calendar exporter back on A first, not later than Sun 15 Nov (the last snapshot ends about 15 Nov); (b) then build B and verify what a closed market allows (file ages, `--compare-dir` parity, calendar; B's symbol specs and the newest-bar check need live quotes, so B's full 56-file proof comes later); (c) close B before the Mon 16 Nov 06:01 open and reopen it after B3 (reversible: closing B never hurts A); (d) no dry rehearsal that weekend; the watchdog log-only install is safe at any time, but it only watches while B runs (with B closed it logs `STANDBY EXPORTS ARE STALE` and nothing else), so it belongs after B is reopened. It was installed on 2026-11-18 once B ran again (service running, 14 seeded lines, no alert, webhook empty). Decision 1 stays open before any live promote or Stage B5. Progress: (a) was done on 2026-11-14 (exporter re-attached on A at 12:14 UTC, verifier on A 56 of 56 PASS at 12:22 UTC); (b) B was built and verified the same day at 13:46 UTC (58 of 59 PASS, OHLC and config parity PASS, only `symbol specs` missing as expected; A is not portable, so B was built from A's AppData data folder, see the hand-off); B was closed that evening. The first real run of the switch tool showed that the live `MT5Collector` has no `--export-dir` (AppParameters is only `C:\Scripts\collector\export_collector_validator_v2.py`), so the first version of the tool could not move it to B. **Fixed in the repository on 2026-11-14 (Davin's go in chat)** (hand-off, finding 17; finding 1 is corrected there too): the tool adds, replaces or removes the argument and reads the script's default to say which terminal is active; `promote_terminal.bat` shows a note for such a service; runbooks 9.1 and 9.3 are rewritten for A's AppData layout, and both runbooks and `mt5-terminal-promote.md` use the real script path and the no-argument string. Davin then copied `switch_collector_terminal.py` and `promote_terminal.bat` to `C:\Scripts\admin\` (SHA-256 matched) and ran `status`, `plan --to B` and `plan --to A` on 2026-11-14: exactly the expected output, so the VPS copy of the collector script defaults to A's folder (output in the hand-off), and the batch menu's first screen showed terminal A with the built-in-default note. No `apply`, no promote and no dry rehearsal before B3 and B4 are done, Decision 1 is settled and B has run through a market session.
> **Changed & verified:** NEW in `backend-stack-c/.../v2_29_data_pipeline_architecture/active-standby-terminal-operation-for-admin/`: `verify_terminal_exports.py` (read-only: 56 files, 120 s, newest bar, 3,000 OHLCV bars, new statistic sections, calendar, symbol specs, `--compare-dir` OHLC and `config_hash` parity), `switch_collector_terminal.py` (the only code that changes the service: it adds, replaces or removes the `--export-dir` argument and nothing else, with backup and read-back) and their tests (39 and 48; mutation checks 24 and 32, none survived). REWRITTEN `promote_terminal.bat`: the old one rebuilt AppParameters from constants (an explicit `--export-dir`, `--db` and `--timeframes`) instead of editing the live string, and assumed `C:\MT5-A`, so a switch back to A would have pointed the service at a missing folder; it also printed Thai-only text; the new one is an English menu over the tools (12 scenarios, 40 checks under real `cmd.exe`, with a note for a service that has no `--export-dir`). `install_centroid_watchdog_service.bat` (active dir `C:\MT5\MQL5\Files`, existence guards), `OPERATIONAL_RUNBOOK_EN.md` / `_TH.md` (counts 30 + calendar + symbol specs, real log lines, §8.6, §9 build B, §10 rehearsal) and `docs/runbooks/mt5-terminal-promote.md` §7. `test_stale_export_guard.py` 9/9 unchanged. Standing fact: a promote is any change of the terminal name, of ANY source's `config_hash` or of ANY source's projection mode (`railway-gateway/src/cycle/retuning.ts`, rule 1), so nothing may be re-tuned, frozen or loaded on the live terminal during B3; building B is safe (the collector reads one directory).
> **Unconfirmed / found:** Davin's read-only checks on the VPS (2026-11-11: 2 cores / 4 logical CPUs, 8 GB RAM with 4.3 GB free, the currency-index service not installed) passed 55 of 56 files on terminal A, and the one FAIL is a production finding: **`EconomicCalendar.txt` on A is 9.8 days old** (last write 2026-11-01 03:59 UTC; cause found 2026-11-11: Davin had removed the exporter EA from A's charts by hand; the B3 sensors do not read it, the product features do; the last snapshot reaches only to about 2026-11-15); the CPU was measured (A saturates one logical CPU, 98 % of it over 10 h; the machine averaged 29 % and peaked at 53 %; estimate with B added 54 % / 79 %, arithmetic only, so build B while the market is closed; agreed 2026-11-11: close B before the Monday open and reopen it after B3), the calendar fix (put the exporter back on A in the closed market from Sat 14 Nov 04:59 Bangkok, before A is cloned to B; steps in runbook §7, Issue 3) had Davin's go (given 2026-11-11) and was done on 2026-11-14 (56 of 56 on A; the VPS database holds the new rows since the Monday open: 547 at the first import, none unpushed, events reaching 2026-12-02), and the reworked switch tool ran on the VPS read-only on 2026-11-14 (`status`, `plan --to B`, `plan --to A`) and so did the batch menu's first screen, while `apply` and the other menu items have not (they were tested against a throw-away HKCU key, fakes and stub tools); `test_centroid_watchdog.py` not run here (no `requests` module; the file is unchanged and still defaults `ACTIVE_DIR` to `C:/MT5-A` in code, unused because the installer sets the variable); MetaTrader loading the generated `.set` presets, the CPU cost of a second terminal on this VPS and the Friday-before-close live-rehearsal idea are untested; terminal S is not built and the currency-index engine's `CGI_EXPORT_DIR` defaults to terminal A's folder; `install_services.bat` keeps its old layout comments (re-run hazard). **B's feed lags (found 2026-11-18, watched overnight, read 2026-11-19):** B's indicator thread sits at exactly one logical CPU around the clock, also in the market break when A falls to 0.3 %, and B's exported bars fall behind by up to 1 h 45 min in the busy hours (A passed all 136 rounds, production untouched); B runs the indicator builds from before the SSA throttle of commit `8db6c851` (A has run the throttled builds since its restart on 2026-11-17 16:38Z and has been fast since, after being as slow as B on every trading day of 10 to 17 Nov; B's prices are identical to A's; confirmed by the `.ex5` file dates on the VPS: B's are from 10 Nov, A's from 17 Nov; hand-off, finding 18 and the last bullets of "VPS steps"), the Watchdog cannot see a lagging standby (its `ALERT PAYLOAD` lines, 37 on 19 Nov, are mostly old centroids re-announced as new; the webhook stays empty; a recency-filter patch is prepared, tested on the Executor's machine, not deployed or committed: `docs/handoffs/2026-11-20-centroid-watchdog-recency-filter.md`), and B was not a valid standby until it kept up. **Fixed on 2026-11-19 at 04:32Z** (A's 10 builds copied to B; at 05:04Z the verifier passed 59 of 59 and B's CPU was 13.5 % against A's 13.8 %); the proof through the busy US session came on 2026-11-20 (B passed with its lag within 600 s in every round from 14:30Z to 21:00Z of 19 Nov; one transient failure of A and B together at 18:49Z). A's slow days fall in the B3 window, and the collector's log shows the cost: only 579 of 2,107 slots tried validated from 10 to 17 Nov (27 %), against 366 of 366 on both 18 and 19 Nov (hand-off, finding 19; whether B3 is counted from 18 Nov is for Davin and the Advisor to decide). `current-state.md` held two entries before this one; the oldest (2026-10-31 credential clean-up) was rotated into `history/2026-10-sessions.md`.

<!-- session 2026-11-08 pgadmin-exposure-check -->

> **Ad-hoc session (2026-11-08), `main`: a read-only exposure check for the pgAdmin 9.19 security release, and a post-restore pgAdmin check added to the chat-stack runbook. Docs only; committed locally as `9ecc7ccf` (`docs(runbook): check for pgAdmin first after restoring the chat VPS`), NOT pushed, deployed or applied.**
> **Needs from Davin:** (1) the next time the chat VPS is restored from a snapshot or rebuilt, run the two commands in the first subsection of §4 of `docs/runbooks/contabo-chat-stack.md` before anything else and report the result (the Executor does not log in to the VPS); (2) the push of that commit with his other local commits, when he chooses (a push to `main` redeploys; this change is docs only).
> **Changed & verified:** `docs/runbooks/contabo-chat-stack.md` (a callout under the intro, and a first subsection in §4 with the two commands and what to do on a hit), `.claude/architecture/infrastructure.md` (one standing-fact bullet), `.claude/state/waiting-on.md` (one open item) and this entry with its rotation. Prettier clean (`--check --end-of-line auto`) on every touched file; line endings uniform when checked (CRLF, no bare LF); the commit hook's `prettier --write` has since rewritten the six files as LF on disk, like the other tool-written state files. The check itself: `git grep` over tracked and untracked files finds pgAdmin only in `backend-stack-b/.../implementation/docker-compose.yml` (a local-development compose file, excluded from Vercel by `.vercelignore`, named by no CI or deploy config) and in `seed-code/stack-auth/**` (read-only vendor code, skipped by the CI scans, excluded from Vercel and Railway); no dependency, lockfile, workflow, Dockerfile or Railway/Vercel config names it; Docker on the dev machine holds no pgAdmin container, image or volume; Davin checked the Railway project and the Windows VPS himself (not found).
> **Unconfirmed / found:** not checked: the chat VPS (not reachable at the time; its compose file has no pgAdmin), other people's machines, and any service created by hand in a dashboard that Davin did not open. The claim itself was read from the official release notes: pgAdmin 9.19 (2026-10-29) lists 15 CVEs, many of them in server mode. `current-state.md` held two entries before this one; the oldest (WS-17, the Postgres TLS spike) was rotated into `history/2026-10-sessions.md`.
