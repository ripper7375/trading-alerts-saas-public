---
type: Concept/SessionHistory
status: archived
period: 2026-12-01..2026-12-31
source: .claude/state/current-state.md (rotated entries)
tags: [history, sessions, 2026-12]
---

# Session history — December 2026

Entries rotated out of `current-state.md` by [session-lifecycle](../../protocols/session-lifecycle.md), verbatim, newest first (only the relative link prefixes are adjusted for this folder's depth).

<!-- session 2026-12-31 reseller-public-texts -->

> **The public texts for a reseller code that does not work are in Production (2026-12-31).**
> **Needs from Davin:** the lawyer's read of the new `/privacy` paragraph on payment slips, which shows now; clause 3.5
> and a browser walkthrough before `reseller_claim_enabled` goes on; catch-up once the clip work is committed.
> **Changed & verified:** [PR #743](https://github.com/ripper7375/trading-alerts-saas-public/pull/743) (`d26aaa3a5`) adds two steps to `/reseller` (11 in one sequence) and one
> paragraph to the Reseller Directory, both only while claim on redeem is on, and the slip paragraph on `/privacy`, in
> all 20 dictionaries. Davin approved the Thai and English. Before the merge: `TZ=UTC npm run test:ci` 31,325 passed,
> 0 failed, 107 skipped; build succeeds; preflight `SAFE TO MERGE` (no migration, no variable). After it: Vercel success,
> five Railway statuses "no deployment needed"; live `/privacy` shows the paragraph, `/reseller` and the directory
> show no new text.
> **Unconfirmed / found:** the pages were not opened in a browser with the switch on; no native reader saw the
> translations besides Thai and English; the post-merge migration check fails as before (held
> `20261114000000_add_trendline_context_tables`); the bundle budget has little room (browser JavaScript 4.07 of 4.1 MB).

<!-- session 2026-12-31 reseller-problem-cases -->

> **Reseller problem cases are in Production, switched off (2026-12-31).**
> **Needs from Davin:** before `reseller_claim_enabled` goes on: the lawyer's clause 3.5, the public texts and a browser
> walkthrough. The decisions and the order are in the [handoff](../../../docs/handoffs/2026-12-31-reseller-problem-cases.md).
> **Changed & verified:** [PR #740](https://github.com/ripper7375/trading-alerts-saas-public/pull/740) (`2937b8b6b`) is merged;
> `20261231000000_reseller_problem_cases` was applied to production by Davin and the merge gate confirmed it. All 6
> deployment statuses of the merge commit are success (`operation-service` and its worker deployed; three services had no
> change); `/`, `/login` and `/redeem` answered 200 and the new case APIs 401 without a session. A buyer whose code does
> not work gets a case on `/redeem`; accepting an appeal issues a 30-day DavinTrade code, cancels the buyer's locked
> codes of that reseller and records the debt. Before the merge: `TZ=UTC npm run test:ci` 31,264 passed, 0 failed,
> 107 skipped; build succeeds; real-database spec 13/13.
> **Unconfirmed / found:** nothing was opened in a browser; the slip upload never reached real storage; no native reader
> saw the translations; production grants and logs were not checked; the public `/reseller` texts are not written.

<!-- session 2026-12-31 user-ban-ub5-complete -->

> **User ban: the sign-up restriction (UB-5) is in Production, switched off (2026-12-31).**
> **Needs from Davin:** nothing until a switch is wanted; the conditions are in [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #736 (`28113ee80`), #738 (`2e5b67859`) and #739 (`a4b7d0c65`) are merged, as is #737
> (`a0af86e78`, public pages for search engines and AI assistants, another session). All 6 deployment statuses of
> `a4b7d0c65` are success; `/`, `/login`, `/privacy` and `/register` answered 200. No migration and no new variable.
> #736 adds a sign-in security record, #738 lets an Admin restrict re-registration of a terminated account, and #739
> adds the Admin screens to review, allow and correct that. `user_ban.identity_capture` and `user_ban.signup_guard`
> default to `off`.
> **Unconfirmed / found:** register, social sign-in, the Terminate dialog and the two new Admin tabs were not clicked
> through in a browser; the restriction has not run with a switch on in Production; the new privacy texts are live but
> not read by a lawyer. Test counts are the build sessions' reports, not re-run here.

<!-- session 2026-12-30 free-sample-review-t2 -->

> **Free-sample review (T2) is in Production, switched off (2026-12-30).**
> **Needs from Davin:** nothing until the switch is wanted; the conditions are in [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #731 (`840c827da`), #732 (`94cad5075`), #733 (`94c24f3ee`) and #734 (`e601878e5`) are
> merged; all 6 deployment statuses of the #734 merge commit are success, and `/`, `/login` and `/privacy` answered 200.
> The review records findings for Admin, an Admin can end or restore an extra free sample, `/redeem` asks for consent,
> and Privacy and Terms carry new texts. Automatic actions exist only in `trial_abuse.mode` = `enforce`; the default is
> `off`. No migration and no grant in the four.
> **Unconfirmed / found:** the new Admin screens were never opened in a browser; the job has not run with the mode on;
> production database grants were not checked; no full redemption was run in a browser; no native speaker read the
> translations. The Privacy effective date stays 7 December 2026 (Davin, 2026-12-30).

<!-- session 2026-12-30 user-ban-ub4-complete -->

> **User ban: appeals and user e-mails are in Production, so UB-4 is complete (2026-12-30).**
> **Needs from Davin:** the open items in [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #727 (`ff6da4d5b`), #728 (`9490389f3`, a test that a suspended account reached through a
> linked sign-in is refused) and #729 (`e3a153a21`) are merged; all 6 deployment statuses of the #729 merge commit are
> success. `UB_KEYRING` is on Vercel (name checked 2026-12-29).
> **Reported, not re-checked here:** Davin saw a real e-mail arrive, and `operation-service` and its worker logged no
> error after the deploy (UB-4d session).

<!-- session 2026-12-29 user-ban-ub3e-to-ub4b -->

> **User ban: Stripe actions and the first two appeal units are in Production (2026-12-29).**
> **Needs from Davin:** `UB_KEYRING` on Vercel before the UB-4c merge; the open items in [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #721 (`e34365d7`), #723 (`b3de8653`) and #724 (`8fd7fb1e`) are merged; the deployment
> statuses of each merge commit are success, and `/`, `/login` and `/account-suspended` answered 200. Railway variable
> names (no values): `operation-service` has `UB_KEYRING`; `operation-service-worker` has `RESEND_API_KEY`,
> `RESEND_FROM_EMAIL` and `NEXTAUTH_URL`. No migration or grant in the three.
> **Unconfirmed / found:** no appeal, Terminate or live-key Stripe action was run in Production; Vercel variables were
> not read. `i18n-compliance.md` now counts 20 dictionaries, as the code does.

<!-- session 2026-12-29 state-gap-closure -->

> **State files reconciled with `main` and Production (2026-12-29), branch `docs/state-gaps-2026-12-29`.**
> **Needs from Davin:** the open items in [waiting-on](../waiting-on.md).
> **Changed & verified:** recorded PRs #717, #718, #719 and #720; closed the payout-notice wording, the `wallet()` spec
> and two migration items; corrected TA-T5 and the build-step migrations. Evidence: `git`, the production migration
> check, Railway deployment and variable names (no values), CI runs. Local clean-up: two merged branches and the
> `D:/wt1` worktree with its branch were removed (an empty locked folder `D:\wt1` remains).
> **Unconfirmed / found:** `<MARKETING_DB>`, Vercel variables and third-party dashboards were not read.

<!-- session 2026-12-29 redeem-page-header -->

> **`/redeem` has the site header again (2026-12-29), branch `fix/redeem-page-header`,
> [PR #720](https://github.com/ripper7375/trading-alerts-saas-public/pull/720).**
> **Needs from Davin:** merge of PR #720, which goes through merge-preflight.
> **Changed & verified:** `/redeem` is outside `app/(marketing)`, so it had no header; `app/redeem/layout.tsx` now
> renders `MarketingNavbar`, and `__tests__/app/redeem-layout.test.tsx` holds it. Redeem tests 85 pass; type-check,
> ESLint and Prettier are clean; local dev server, signed out, showed the header at 1440 px and 375 px.
> **Unconfirmed / found:** the signed-in view was not opened. The header shows "Log In" to signed-in visitors too, as on
> `/pricing` and `/reseller`.
> **Update 2026-12-29:** PR #720 is merged (`39676392`); every deployment status of that commit is success.

<!-- session 2026-12-28 typescript-side-by-side -->

> **TypeScript 7.1 runs the root type-check, tools keep the 6.0 API (2026-12-28, step 3 of the upgrade), branch
> `chore/ts-upgrade-step3`.**
> **Needs from Davin:** merge of PR #718, which goes through merge-preflight.
> **Changed & verified:** root `package.json` has `typescript` = `npm:@typescript/typescript6@6.0.2` and
> `@typescript/native` = `npm:typescript@7.1.2`, plus the lockfile. `tsc` is 7.1.2, `tsc6` and
> `require('typescript')` are 6.0.3. Against a fresh 6.0 baseline on `109fee66`: the same 1,592 project files,
> type-check 0 errors (37 s to 4 s) and a planted error is caught; lint and build pass; 30,270 tests pass, 104 skipped
> (three shards, `TZ=UTC`, no coverage). Steps 1 and 2 (PRs #608, #609) were merged on 2026-12-19.
> **Unconfirmed / found:** `next build` still type-checks with 6.0, because Next picks `tsc6` from the
> `typescript` package. The three services stay on `~6.0.3`. A full move to 7.1 waits for typescript-eslint,
> ts-jest, Nest CLI, ts-node, openapi-typescript and the tests that import `typescript`. CI has not run on the branch.
> **Update 2026-12-29:** PR #718 is merged (`dd8b7b2e`) and CI's `Tests` run on that commit succeeded.

<!-- session 2026-12-27 user-ban-actions-and-payout-hold -->

> **User ban: the admin console bans and unbans (partner accounts too), money of partners that are not active is held,
> and a banned account is shown a suspended page; all merged and deployed (2026-12-27).**
> **Needs from Davin:** see [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #697 (`b802df61`, payout hold; a read-only count on Production returned no rows first),
> #703 (`2129223e`, a cancelled Wise batch releases its commissions; Davin applied
> `20261227010000_disbursement_release_commission` before the merge), #700 (`1ee66de2`, reseller Wise batch cancel) and
> #699 (`e581d18a`, ban actions). Every deployment succeeded and no error was logged. Davin banned and unbanned one test
> FREE account: sign-in refused, then accepted; no gate warning on the case page while banned, so web and services use
> the same Redis; both events were delivered.
> **Unconfirmed / found:** no ban e-mail is sent until UB-4. Terminate was not tried; the payout hold has held no one
> yet. `npx prisma` fails in some worktrees ("Cannot find module"): run `node node_modules/prisma/build/index.js`.
> **Later the same day:** PRs 709 (`a20fa153`, affiliate accounts can be banned), 710 (`0bc28246`, reseller money is
> held), 712 (`e14b5ba3`, reseller accounts can be banned) and 714 (`5eb6b1d2`, `/account-suspended` page, also reached
> by a ban while the app is open) were merged and deployed. Davin then tried a ban against the new page on Production
> and reported that it works. No partner has been banned.

<!-- session 2026-12-27 bundle-size-and-load-tests -->

> **Deployed bundle cut and capped, load tests can now fail (2026-12-27): PRs 696, 698, 701, 702, 704, 705, 706 and
> 707 are merged (`8ccdcfed`).**
> **Needs from Davin:** nothing for the merged work; two optional settings are in [waiting-on](../waiting-on.md).
> **Changed & verified:** pages function 42.48 -> 31.04 MB: no `davintrade-stack-d-and-e` files in `/dev` traces (702),
> one copy of each dictionary in the server function (704). The `en-GB` client dictionary is trimmed, home page
> JavaScript 546 -> 467 KB (696). `bundle-budget.json` and `scripts/ci/bundle-budget.mjs` replace the old size step
> (706); on `main` the job passed (pages 31.02 MB, API routes 22.24 MB, browser 3.94 MB gzip, `.next` 75.20 MB). k6
> is installed by an action, a wrong answer fails a test, and the weekly run is skipped until it has a target (698, 701,
> 705, 707); tests 03 and 04 create no alerts or Stripe sessions, on purpose. Before 704 merged, 993 suites / 30,053
> tests passed locally. After the last merge the public pages answered 200 with no runtime errors.
> **Unconfirmed / found:** signed-in pages were not opened after 704; there is no load-test target yet.

<!-- session 2026-12-26 user-ban-progress-and-merge-queue -->

> **User ban: foundations, enforcement, the admin sign-in and the read-only admin console (UB-1, UB-2, UB-3a, UB-3b)
> are on `main`; no real account has been banned (2026-12-26).**
> **Needs from Davin:** nothing for the merged work; before the first real ban see [waiting-on](../waiting-on.md).
> **Changed & verified:** PRs #621 and #624 (schema, shared code), #654 and #668 (refusal at every gate; ban, unban and
> terminate), #679 (`f2d42860`, admin sign-in for the ban routes, which no longer accept the service token) and #688
> (`e130823d`, case lists and a case page, no action buttons). The merge queue of 2026-12-25 (#681, #679, #682, #683,
> #684) is merged and deployed; after it `operation-service` answered `/health` 200, and the ban route had answered
> 401 without credentials.
> **Unconfirmed / found:** no ban and no admin-session call was made on Production; the console and #683 (global error
> page) were not opened in a browser there. Actions in the console are the next step.

<!-- session 2026-12-26 reseller-reviews-stage2 -->

> **Reseller ratings and reviews, Stage 2 (2026-12-26): merged to `main` (PR 685); the switch is off.**
> **Needs from Davin:** lawyer check before turning `reseller_reviews_enabled` on.
> **Changed & verified:** one rating per customer and reseller, public reviews page, moderation queues, portal tab,
> all behind `reseller_reviews_enabled`. `TZ=UTC` tests, `tsc`, lint, build and a local walk-through passed
> ([handoff](../../../docs/handoffs/2026-12-26-reseller-ratings.md)). After the merge, the Production migration check
> listed only the held trendline migration, so `20261227000000_reseller_reviews` is applied.
> **Unconfirmed / found:** self-review only; the two PostgreSQL specs that failed on `main` are fixed (PR 686).

<!-- session 2026-12-25 operation-service-shutdown -->

> **`operation-service` shutdown crash fixed (2026-12-25): merged to `main` (PR 684, `48ed8371`) and deployed.**
> **Needs from Davin:** None.
> **Changed & verified:** the gateway and `RedisService` quit Redis in `onApplicationShutdown`, after the websocket and
> HTTP servers close; the socket.io adapter unsubscribes only while its connection is ready. New
> `realtime.gateway.shutdown.spec.ts` and `test/redis-server-fake.ts` failed before the fix. On the latest `main`,
> `operation-service` `tsc`, build and Jest passed (counts in the PR). Local Docker, real Redis, SIGTERM: unfixed exit 1 with
> the production stack; fixed exit 0 with a client connected, with Redis down, and in the worker.
> **Unconfirmed / found:** not observed on Railway; the first deploy with this fix still crashes once, in the instance
> being replaced. Duplicate alerts across instances: fixed, merged (PR 680).

<!-- session 2026-12-25 realtime-duplicate-delivery -->

> **Realtime events arrive once when two `operation-service` instances run (2026-12-25): merged to `main` (PR 680,
> `f9dd8caf`) and deployed.** Each browser used to get one copy per instance, so twice during every deploy.
> **Needs from Davin:** None.
> **Changed & verified:** `realtime.gateway.ts` sends `notification`, `alert_fired` and `pro_time_changed` with
> `server.local`, to its own sockets only. A two-instance test on one Redis got two copies before and one after.
> `operation-service` types, tests (1518 passed, 15 skipped) and build; 57 PR checks green.
> **After the merge:** `operation-service` and its worker deployed, the other Railway services were skipped, Vercel
> passed; `/health` and the socket.io handshake answered 200, and the new instance subscribed to its three channels.
> The migration-history check failed on the known unapplied `20261114000000_add_trendline_context_tables`.
> **Unconfirmed / found:** no real alert was fired on Production. The shutdown-order fix is separate work; once it
> is on `main`, the `adapter.close` stub in `realtime.gateway.fanout.spec.ts` can go. The first case of
> `lazy-charts.test.tsx` took 51 s against its 30 s limit and failed one push while another test run was going.

<!-- session 2026-12-25 subscription-missing-in-stripe -->

> **Billing page no longer offers dead Stripe actions (2026-12-25): merged to `main` (PR 677, `23bc9b35`) and
> deployed.** `GET /api/subscription` had logged `No such subscription` since 2026-12-13.
> **Needs from Davin:** look up the live webhook that found no row (see [waiting-on](../waiting-on.md)).
> **Changed & verified:** for `resource_missing` on the subscription lookup, `app/api/subscription/route.ts` returns no
> actions, no renewal and no period end, and writes nothing (a wrong key would answer the same for everyone). Four new
> cases in `subscription-get.test.ts`, the two behaviour ones red before. Types, lint, `next build`, root Jest 973
> suites / 29599 passed (6 / 104 skipped) by hand; 29 PR checks green.
> **Cause and repair:** production rows still held Stripe **test-mode** ids from before the live keys. Davin ran one SQL
> statement: three test accounts are now FREE with the ids cleared, with no invoice or commission rows behind them.
> Before any change of Stripe account, check every stored id against the new key.
> **After the merge:** Vercel deployed; every Railway service was skipped (watched paths unchanged); no runtime errors
> in the first minutes; `/` and `/pricing` 200, the billing APIs 401 signed out. The migration-history check failed on the
> known unapplied `20261114000000_add_trendline_context_tables`.
> **Unconfirmed / found:** the signed-in billing page was not opened in a browser. The page shows PRO with no buttons and
> no explanation in this case. The commit and first push ran without hooks (new worktree, no `.husky/_`).

<!-- session 2026-12-25 theme-toggle-stale-tab -->

> **Theme toggle no longer replaces the site with the error page (2026-12-25): merged to `main` (PR 675, `4a5f812d`) and
> deployed.**
> **Needs from Davin:** None for this fix. A tab opened before the deploy still runs the old code: reload it once.
> **Changed & verified:** `appearance-provider.tsx` catches a failed save; `appearance-provider-save-failure.test.tsx`
> failed before and passes after; all 29 PR checks green. Reproduced before the fix with a tab opened before a deploy
> (`UnrecognizedActionError`).
> **After the merge:** Vercel deployed; every Railway service was skipped (watched paths unchanged); no error logs on the
> new deployment when read. On davintrade.app the toggle saved (200), and with the save faked to fail the theme still
> changed and the page stayed. The migration-history check failed on the known unapplied
> `20261114000000_add_trendline_context_tables`.
> **Unconfirmed / found:** `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is now set for Production (checked by name only). Not yet
> shown that action ids survive a deploy: the theme save id began `409f7e0c` on this one, so compare after the next. In an
> old tab the choice is still not saved until reload. The global error page stays in English for an Arabic visitor
> (separate session).

<!-- session 2026-12-25 reseller-claim-activation -->

> **Reseller claim on redeem (2026-12-25): a buyer can register an unpaid code and gets PRO once the wholesale payment is confirmed; fake, cancelled and reused codes warn at once. Merged to `main` (PR 672, `8c16b69c`) and deployed; the claim switch is off.**
> **Needs from Davin:** before the switch goes on, the lawyer's review of contract v3.4 and the rollout order in the [handoff](../../../docs/handoffs/2026-12-25-reseller-claim-activation.md); say whether any reseller has already signed v3.3 or received codes; decide the two questions under "Open for Davin" there.
> **Changed & verified:** types, lint, `next build`, root Jest 968 suites / 29571 passed (6 / 104 skipped), all 72 migrations on an empty scratch database, reseller database specs, a local browser walk-through; `money-service` unchanged. Final review fixes are in (`8c93bbd5`). After the merge: Vercel, `operation-service` and its worker deployed, `/health` 200, the new routes answer 401 without a sign-in, 8 crons registered, no error logged by the new deployment.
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

<!-- session 2026-12-25 drawings-free-create -->

> **Drawings API now refuses FREE creation (2026-12-25): merged to `main` (PR 669, `a7801b1e`) and deployed.**
> **Needs from Davin:** optionally, try a create signed in as FREE on production (expect 403). `PATCH` still accepts a FREE
> style change (colour, width, text); he shipped it without a block.
> **Changed & verified:** `POST /api/drawings` and `operation-service` `POST /drawings` answer 403
> `Drawing tools are a PRO feature` to any tier but PRO; `DRAWING_LIMITS.FREE` is 0; OpenAPI part 21 says so. `GET`, `PATCH`
> and `DELETE` unchanged. New `__tests__/api/drawings.test.ts`. Types (root and `operation-service`), lint and format of the
> changed files passed; root Jest 950 suites / 29270 passed (6 / 104 skipped); `operation-service` 85 / 1430 (1 / 8 skipped).
> **After the merge:** Vercel, `operation-service` and its worker deployed (the other services were skipped); `/health`
> 200; a request without a sign-in gets 401 on both sides. On `main` only the held-migration check had failed when read.
> **Unconfirmed / found:** the FREE refusal was not tried with a real account. A PRO plan that expires while the chart is
> open can still draw until the session refreshes, and that line is not saved (no error shown). Read from code, not run.

<!-- session 2026-12-25 chart-line-alerts -->

> **Two-chart line alerts (2026-12-25): a PRO trader can add, list and remove an alert on the selected drawing from the top bar, and extend a trendline to the right. Built on `claude/zen-nightingale-b06925`, behind `NEXT_PUBLIC_LINE_ALERTS_ENABLED` (off).**
> **Needs from Davin:** None for the merge; he approved commit, PR and merge (2026-12-25; flag off, no migration or grant). Before the flag goes on: the `prices:*` choice (3A/3B/3C).
> **Changed & verified:** with `main` (`95a8d68d`) merged in, types, lint, operating docs and `next build` passed; root Jest 949 suites / 29263 passed (6 / 104 skipped); preflight `SAFE TO MERGE` with the flag line ticked. Browser: `/dev/workspace`, sample data, drawings and alerts APIs stood in.
> **Unconfirmed / found:** nothing saved to a real database, no alert fired, no touch device. The alerts list shows `TRENDLINE · either` and `line` in English. With PR 664's right-click menu (checked in the browser), `Delete` pressed in the menu erased the drawing behind it, and so its alerts; fixed on this branch.

<!-- session 2026-12-25 chart-share-social -->

> **Chart sharing (2026-12-25): a right-click menu and a share button on each chart, merged to `main` (PR 664, `95a8d68d`).**
> **Needs from Davin:** try one real paste per platform, and the share sheet on an iPhone.
> **Changed & verified:** right-click on a chart opens its own menu (save, copy, share) in place of the browser's; a share button at each chart's top left opens the same dialog (10 platforms, and the device's share sheet where there is one); nothing is uploaded. New `chart-share.ts`, `chart-image-menu.tsx`, `share-chart-dialog.tsx`; `charts.share.*` in all 20 dictionaries. Types, lint, root Jest 946 suites / 29210 passed (6 suites skipped), `next build` passed. Browser: a temporary page with sample bars (removed), desktop, 375 px and dark.
> **Unconfirmed / found:** no real post to any platform, no real share sheet or iPhone; the test browser refuses clipboard writes, so a successful copy was simulated; translations are drafts; "Inspect" is no longer in the chart's right-click menu.

<!-- session 2026-12-25 chart-drawing-toolbar -->

> **Two-chart drawing toolbar (2026-12-25): a drawing's text, colour and width can be edited, and FREE sees the tools locked. Merged to `main` (PR 665, `67a849d5`).**
> **Needs from Davin:** None. **Decided (2026-12-25):** he approved commit, PR and merge (merging deploys; no migration, grant or environment change). He was told that an expired PRO account (now FREE) can still see, move and delete drawings saved earlier and cannot draw new ones, and that the drawings API still accepts up to 10 from FREE, and approved the merge without change.
> **Changed & verified:** an "Edit style" button in the top bar opens the selected drawing's editor; for FREE the six tools and that button lead to the upgrade modal or `/pricing` (new key in all 20 dictionaries). Also fixed: saves run one at a time (quick edits could be stored out of order), and `Delete` inside a dialog no longer erases the drawing behind it. Root Jest 945 suites / 29212 passed (6 / 104 skipped); types, lint and `next build` passed. Browser: `/dev/workspace`, sample data, drawings API stood in.
> **Unconfirmed / found:** no save to a real database, no touch device. From the code, a text mark's box is sized for Latin letters, so a Chinese or Japanese label would overflow it.

<!-- session 2026-12-25 chart-image-and-drawing -->

> **Terminal chart (2026-12-25): saving the picture and mouse drawing fixed; merged to `main` (PR 662, `cd3e6992`).**
> **Needs from Davin:** line alerts still need the `prices:*` choice (3A/3B/3C).
> **Changed & verified:** right-click saves the whole chart (drawings, overlays, labels), also over blank space; PRO draws all six tools with the mouse, also in blank space, where slots count XAUUSD trading time (`marketTime.ts`); only one drawing is selected across the two charts, so the trash button cannot erase a second one; FREE still cannot draw. Root Jest 937 suites / 29056 passed and `next build` passed before the fast-forward to `adf8c864`; after it types, lint and 441 chart tests passed. Browser: `/dev/workspace`, sample data.
> **Unconfirmed / found:** no save to a real database, no touch device, the native Save dialog was not completed; holidays are not in the market calendar; across a closure a sloped line's alert price (clock time) differs from the drawn line; a text mark always reads "Text".

<!-- session 2026-12-24 redeem-signup-return -->

> **Free sample follow-up (2026-12-24): a new e-mail user is now brought back to finish activating their code (M2 open item 10). MERGED as [PR #656](https://github.com/ripper7375/trading-alerts-saas-public/pull/656) (`26edf0f2`); Vercel deployed, Railway skipped (watched paths not modified).**
> **Needs from Davin:** try a real e-mail sign-up on Production: open `/redeem` signed out, Create Account, verify, sign in in the same window; the card should appear (no code needed).
> **Changed & verified:** client only, no auth flow changed: new `lib/reseller/pending-code.ts` and `components/reseller/pending-code-prompt.tsx` (mounted in `client-providers.tsx`), `redeem-view.tsx`, 2 strings in all 20 dictionaries. `tsc` 0, lint 0, root Jest on the branch 919 suites / 28747 passed (5 skipped); unit, integration and full test checks on `main` passed; `/`, `/redeem`, `/pricing`, `/login` answer 200; card placement viewed in a browser with a faked session.
> **Unconfirmed / found:** no real sign-up run; `next build` not run locally (the PR's build check passed); translations are drafts; the card cannot follow a user to another browser or device. Noticed, not changed: the referral code check in `components/auth/register-form.tsx` is a client-side mock.

<!-- session 2026-12-23 reseller-view-bonus-m4 -->

> **Reseller View Bonus v2, Milestone 4 (2026-12-23): monthly Wise payout batches and reseller Wise recipients, behind `RESELLER_WISE_PAYOUT_ENABLED` (off), on `feat/reseller-view-bonus-m4`, in a draft PR against `main`, not merged.**
> **Needs from Davin:** sign off the `money-service` change before the merge; close Pre-M4. **Done:** he applied the two `2026122203/04` migrations to `<PROD_DB>`. **Decided:** keep the bounce hold and the sweep bound; the notice wording waits for M0 / polish.
> **Changed & verified:** types (both apps), lint, audit, operating docs 0; root Jest 905 suites / 28100 passed plus 4 new screen tests; money-service 93 suites / 1785 passed; PG 18 specs 53 (as `money_svc`) + 44 passed.
> **Unconfirmed / found:** nothing ran against real Wise; no screen was viewed in a browser; `next build` not run; translations are drafts. Details: [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).

<!-- session 2026-12-22 reseller-view-bonus-m3 -->

> **Reseller View Bonus v2, Milestone 3 (2026-12-22): YouTube OAuth and Analytics API verification, behind `RESELLER_YOUTUBE_API_ENABLED` (off). MERGED as [PR #640](https://github.com/ripper7375/trading-alerts-saas-public/pull/640) (`02cabbd0`); migration `20261222020000_reseller_view_bonus_v2_m3` applied to `<PROD_DB>`; Vercel live, Railway skipped; the five new variables are deliberately unset.**
> **Needs from Davin:** finish Pre-M3 (separate Google Cloud project, consent verification, `YOUTUBE_OAUTH_*`). **Decided:** batch approval pays on the API figure; M0 amends v3.3 Clauses 5.2 and 5.5 and the privacy policy before the switch or v3.3 goes on.
> **Changed & verified:** `validate:types` 0, lint 0, audit 0, root Jest 905 suites / 28059 passed after rebasing on `5fa4e2e8`, reseller migration spec 41 passed on a scratch PostgreSQL 18, operating-docs check 0.
> **Unconfirmed / found:** nothing ran against real Google or Vercel; no screen was viewed in a browser; `next build` not run; translations are drafts. Details: [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m3.md).

<!-- session 2026-12-22 reseller-view-bonus-m2 -->

> **Reseller View Bonus v2, Milestone 2 (2026-12-22): screen-recording upload, AI pre-screen and batch approval. MERGED as [PR #637](https://github.com/ripper7375/trading-alerts-saas-public/pull/637) (`9c5ad15d`); migration `20261222010000_reseller_view_bonus_v2_m2` applied to `<PROD_DB>`; Vercel and `money-service` deployed healthy.**
> **Needs from Davin:** Pre-M2 before the switches go on (3-phone benchmark, evidence bucket + CORS, paid `GEMINI_API_KEY`); the handoff deviations (`maxDuration` 300; batch approval for GREEN recording claims only; the USD 100 monthly review figure). Both switches stay off and new drafts stay v3.1.
> **Changed & verified:** `tsc` 0 (both apps), lint 0, root Jest 891 suites / 27779 passed, money-service 92 suites / 1750 passed, reseller Postgres specs 129 passed on a scratch PostgreSQL 18 with all migrations.
> **Unconfirmed / found:** nothing ran against real R2, Gemini or Vercel; no screen was viewed in a browser; `application.pg.spec.ts` not re-run. Details: [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m2.md).

<!-- session 2026-12-22 merge-gate -->

> **Deploy safety (2026-12-22): `money-service` now auto deploys, and `main` is pull-request only behind a required
> `merge-gate` check (PRs #629, #632; ruleset `main: protect history`, no bypass). Every agent follows
> `.claude/protocols/merge-preflight.md` before any merge.**
> **Needs from Davin:** None. A direct push to `main` from any session or machine is now refused; open a PR.
> **Changed & verified:** `scripts/ci/deploy-requirements.mjs` (10 `node --test` tests), `.github/workflows/merge-gate.yml`
> (`pull_request`: GitHub blocks `pull_request_target` on public repositories), read-only role `merge_gate_ro` and
> secret `PRODUCTION_MIGRATIONS_RO_URL`. Throwaway PRs #630, #631, #633, #634 (closed unmerged): an unapplied
> migration was red and BLOCKED, a documentation change green, a ticked line cleared a variable but not a migration.
> Railway: `money-service` Watch Paths `/money-service/**`; all services Skipped for the merges of #629 and #632.
> **Unconfirmed / found:** the gate does not see webhooks, cron jobs, feature flags or third-party dashboards, and
> cannot read Railway or Vercel variables (the agent checks names). A PR that edits the workflow changes its own gate.
> GitHub reported 131 dependency alerts on `main` (9 critical) at push time; not looked at.

<!-- session 2026-12-22 reseller-view-bonus-m1 -->

> **Reseller View Bonus v2, Milestone 1 (2026-12-22): built and verified in worktree `.claude/worktrees/reseller-m1`, branch `feat/reseller-view-bonus-m1` (from `origin/main` `fe1c2048`). Committed (`c85a08dd`), not pushed; migration `20261222000000_reseller_view_bonus_v2_m1` not applied anywhere.**
> **Needs from Davin:** review; read the v3.3 agreement wording and the translation drafts; follow the rollout order (migration, then monolith and money-service at once) with the reseller program off. v3.1 stays the version for new drafts until M2 is live.
> **Verified:** `tsc` 0 (both apps), lint 0, root Jest 883 suites / 27624 passed, money-service 92 suites / 1735 passed, reseller Postgres specs 124 passed. `application.pg.spec.ts` fails on a stale wallet fixture older than this work. Details and deviations: [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m1.md).

<!-- session 2026-12-21 pro-guardrails -->

> **PRO eligibility guardrails (2026-12-21): Davin's PRO rules audited against the code; the money-loss gaps are closed, a no-card trial may subscribe by card, and a transfer that keeps old days now tells the customer. Committed on branch `fix/pro-eligibility-guardrails`, stacked on `feat/pro-countdown-meter` (cut from it, not from `main`); not pushed, not merged.**
> **Needs from Davin:** (1) **Refunds:** the webhook guard cancels the duplicate card subscription and raises a HIGH `FraudAlert` (`DUPLICATE_PRO_PAYMENT`) but moves no money; an admin refunds. Say if you want an automatic refund (money movement: not done). (2) **Deploy:** money-service (its build runs `prisma generate` for the new FraudAlert subset; no migration) and operation-service (the e-mail paragraph); the monolith carries the same changes behind `MIGRATE_WRITE_APIS_MONEY_STRIPE`. Merge the countdown branch first, or rebase this one onto `main` after it. (3) The 18 new translations of `subscription.carried` are drafts no native reader has seen.
> **Decided by Davin (2026-12-21):** a transfer paid on a transfer plan, a code plan or in a trial stays allowed (the days stack, none is lost) but the customer must be told; redeeming a code in a trial and dLocal early renewal stay as they are; a user may subscribe before the trial ends.
> **Changed & verified:** `lib/billing/held-plan.ts` and its byte copy `money-service/src/stripe/held-plan.ts` (a test compares them): which plan a row holds (CARD = live status; PARTNER_COMP; PREPAID), `cardCheckoutConflictOf`, `runningTrialEndOf`, `trialEndForCheckout`. **Card checkout** (`app/api/checkout/route.ts`, `stripe-checkout.controller.ts`): ALREADY_PRO has one exception, a PRO account that is only in a running trial and holds no plan; its first charge is held to the trial end with Stripe `subscription_data.trial_end` (`createCheckoutSession` gained a last parameter `carryTrialUntil` in both copies), or charged at once when under 2 days 10 minutes remain; never a second trial.
> **Bank transfer:** `availability.ts` is closed while a live card or a partner comp plan runs; `review.ts` refuses approval for a partner plan (`PARTNER_PLAN_ACTIVE`, 409). **Customer notice (new):** when the approved payment starts after days still left on an earlier transfer plan, code plan or trial, `approveTransfer` returns `carriedDays`, adds `carriedDays` and `endsAt` to the `TIER_UPGRADED` outbox payload, and writes an English in-app notice ("Days carried over: N. Your PRO now runs until DD/MM/YYYY HH:mm UTC"); operation-service prints a localized paragraph in the confirmation e-mail (`subscription.carried`, 20 locales in both byte-copied catalogs, `carry` option of `buildSubscriptionConfirmationEmail`) with the days and the end date in the reader's own zone and date format.
> **Stripe webhook, both stacks** (`webhook-handlers.ts`, `stripe-webhook.service.ts`): a paid checkout on an account that holds another live plan is parked: the account is left as it was, the NEW subscription is cancelled, a HIGH alert and an in-app notice are written (`lib/stripe/duplicate-card-payment.ts`; money-service has the same method and a narrow `FraudAlert` subset in its `schema.prisma`). Evidence: `tsc --noEmit` clean in the monolith, money-service and operation-service; eslint clean on the changed monolith files; root jest on billing, transfer, stripe, email, reseller, dlocal, api and integration: 227 suites, 5513 tests passed; money-service: 92 suites, 1714 tests; operation-service: 82 suites, 1379 tests.
> **Unconfirmed / found:** nothing ran against live Stripe; the two-day `trial_end` minimum for Checkout is from Stripe's testing docs. A Checkout session stays payable for 24 hours, so the webhook guard is the backstop and sessions were not shortened. "Partner (Affiliate)" was read as the reseller partner's complimentary plan (`RESELLER_COMP`); no code path grants PRO to an affiliate. The confirmation e-mail used to print "7-Day Free Trial: your card will not be charged" on a bank-transfer payment; it is now left out for `provider: BANK_TRANSFER` only. A card customer who gets no trial (a returning one) still sees that line: found, not changed. A code redeemed on a code plan already shows its new end date but not "days carried over": not changed. dLocal create still checks only `tier=PRO` with an ACTIVE row (retired when `PRICING_V2_ENABLED`). The FraudAlert from money-service was not viewed on the admin fraud page; the e-mail was not rendered in a mail client. Not run: full `test:ci`, build, repo-wide lint.

<!-- session 2026-12-21 pro-countdown-history -->

> **PRO countdown, Phase 2: top-up history under the meter (2026-12-21): built and verified; committed on branch `feat/pro-countdown-meter` (Plan 4); not pushed, not merged.**
> **Needs from Davin:** (1) confirm **Agreement clause 8.2** before the meter is opened: the last four characters of a redeemed code and its days are shown back to its owner (in the repo, clause 8.2 is the rule for the `reseller_*` wholesale keys, which this does not touch; the signed Agreement is not in the repo); (2) the manual check below once Phase 1 is opened to users; (3) everything listed in the Phase 1 entry still stands (merge and deploy Plan 1 first, e2e run, translation read).
> **Changed & verified:** `lib/billing/pro-countdown/top-ups.ts` (server-only read of the user's `REDEEMED` codes, reduced at once to `{ redeemedAt, dayCount, codeLast4 }`; no full code, handle or id leaves the module), `types.ts` (`TopUpRow`, `TOP_UP_ROW_KEYS`), `components/usage/top-up-history.tsx`, the page wiring in `app/usage/page.tsx` (read in the existing `Promise.all`, fail-soft, shown only for an ACTIVE snapshot, behind `PRO_COUNTDOWN_ENABLED`), a guarded `router.refresh()` in `use-pro-countdown.ts` when time is added, and 5 keys `usage.pro_time.history_*` in all 20 dictionaries (drafts). Tests added: top-ups (8), top-up component (5), hook refresh (2), page (5), key table (14 keys x 20 files). Totals and the build are in the Plan 4 close line below.
> **Rulings:** (a) the English of `history_amount` is "{amount} added", not "+{amount}": the translation scan needs a value that differs from English in all 17 languages for any key with three lowercase letters (the placeholder name counts); (b) the row field is `dayCount`, not `days`: the literal `days` in `types.ts` (imported by the page) is an untranslated dictionary key in 6 languages and tripped the scan.
> **Manual check (Davin, seeded dev user):** (1) one row per redeemed code, newest first, in the user's own time zone; (2) redeem a code in a second tab: the chip appears and, within seconds, the new row; (3) a code plan with no redeemed code shows the empty message; (4) `ar` mirrors and the code characters stay left to right; (5) a card, bank-transfer, partner and FREE user show no history.
> **Unconfirmed / found:** the 5 new translations are drafts no native reader has seen; nothing was run against a signed-in browser. Every `REVOKED` write in `money-service/src/reseller` filters `ACTIVE` or `PENDING_PAYMENT` codes, so a redeemed row never changes status.

<!-- session 2026-12-21 pro-countdown-meter -->

> **PRO plan countdown meter on `/usage`, Phase 1 (2026-12-21): committed in 4 commits on branch `feat/pro-countdown-meter` (cut from local `main` at `088a2f65`); not pushed, not merged.**
> **Needs from Davin:** (1) approve the Phase 2 (top-up history) and Phase 3 (push) plans: Plans 4 and 5 in `davintrade-pro-plan-countdown-meter/plans/` and the Phase 3 design `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-phase-3-push-design.md` (written, not built, not committed). Plan 5 needs your explicit sign-off on two operation-service files (the outbox consumer and the realtime gateway) and Plan 4 on Agreement clause 8.2 (the last four characters of a redeemed code shown to its owner);
> (2) before Phase 1 is opened to users: merge **Plan 1 first and deploy `money-service`** (the Executor never deploys), because the meter's "PRO stays on until about HH:MM"
> line assumes the new hourly `@Cron('50 * * * *')` check is live; (3) before the same moment: run `e2e/tests/pro-countdown.spec.ts` and the manual checklist below with a seeded
> **dev** user (the Executor never logs in): `E2E_PRO_COUNTDOWN=1`, `E2E_PRO_EMAIL`, `E2E_PRO_PASSWORD`; the seed is a PRO user whose Subscription has `billingProvider='RESELLER_CODE'`,
> `status='ACTIVE'`, `expiresAt = now + 40 days`, no Stripe or dLocal id; (4) decide whether to delete the other ~400 untracked stale compiled `*.js` / `*.js.map` files under
> `money-service/src` (the 34 in `src/crons` were deleted with your OK). Decisions of 2026-12-21: skip the e2e run and the translation read for now (Phase 1 is not opened to users
> meanwhile) and go straight on to Phase 2 and Phase 3. Kill switch: `PRO_COUNTDOWN_ENABLED=false`.
> **Changed & verified:** commits `1f688b30` (money-service hourly check, `resellerCodeOnly`), `a1c16b76` (`lib/billing/pro-countdown/*`, `app/api/usage/pro-countdown/route.ts`),
> `1bfb270e` (components, `/usage` page, 9 keys in all 20 dictionaries, e2e spec) and the docs commit (design doc `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md`,
> the 3 build plans, this entry). money-service suite with `--moduleFileExtensions ts js json`: 92 suites passed, 1 skipped; 1690 tests passed, 41 skipped. Monolith `npm run test:ci`:
> 867 suites passed, 1 failed, 3 skipped; 26825 tests passed, 19 failed, 67 skipped (baseline before my edits: 853 passed, 2 failed; 26672 passed, 20 failed). The one failing suite,
> `__tests__/lib/reseller/application-flow.test.ts`, fails the same way on the untouched tree and alone. `tsc --noEmit` 0 (monolith and money-service), eslint 0, Prettier clean,
> `npm run build` exit 0 with `/usage` and `/api/usage/pro-countdown` in the route list. After the commits the 27 suites of the new work (555 tests) pass again.
> **Manual checklist:** (1) digits tick and the note shows; (2) `expiresAt` = now + 48 h gives the amber "Expires soon" state, the access line and the link; (3) `expiresAt` 10 minutes ago
> (before the :50 run) gives the run-out state; (4) redeem a code in a second tab: the chip appears within 30 s; (5) light and dark; (6) phone width; (7) `ar` mirrors;
> (8) reduced motion; (9) card, bank-transfer, partner and trial PRO users show no block; (10) a FREE user's page is unchanged.
> **Unconfirmed / found:** the 17 non-English translations are drafts no native reader has seen (Davin: not a big deal). Nothing was run against a signed-in browser. The self-review
> (no subagent was asked for) found and fixed one defect after the full run (a re-sync aborted by hiding the tab counted as a failure; test RED then GREEN). Local `main` is 7 commits
> behind `origin/main` (user-ban UB-1a, reseller program page); a test merge of this branch into `origin/main` is conflict-free (`git merge-tree`), but all 20 dictionaries changed there,
> so rerun `__tests__/lib/i18n` and the page tests after merging. `lib/i18n/dictionaries` has 20 files (`ms-MY` included) while `.claude/rules/i18n-compliance.md` still says 19: the
> rule text is out of date, not the code. The checkout also holds changes this session did not make (Stack C docs, `.claude/state/waiting-on.md`, `next-env.d.ts` quote style): left alone.

<!-- session 2026-12-17 password-budget-e2e-ci-fix -->

> **CI fix: `users.password-budget.e2e.spec.ts` (2026-12-17): committed `740fb99c`, merged as [PR #607](https://github.com/ripper7375/trading-alerts-saas-public/pull/607)
> (`2edb03d6` on `main`); the `NestJS Services CI / operation-service` job passed on the PR (run 50044183523).**
> **Needs from Davin:** nothing. Computer 1 can realign to `origin/main` and update PR #606 from it. PR #606 and `feat/reseller-architecture` were not touched.
> **Changed & verified:** only `operation-service/src/users/users.password-budget.e2e.spec.ts` (a test defect; no production code).
> The file binds the HTTP server once (`await app.listen(0)` in `beforeAll`), so `supertest` no longer starts and closes its own
> listener when the first request of the 8-way burst finishes. Requests are tracked and awaited in `afterEach`. The burst test uses
> `Promise.allSettled` and asserts 0 rejected, 5 x 401, 3 x 429 and 5 `bcrypt.compare` calls. `afterAll` runs `closeAllConnections?.()`
> then `app.close()`. Before the push: the spec passed 10 of 10 runs (`--detectOpenHandles`, no warnings); `npm test -- --ci` passed
> twice. On `main` after the merge: `prisma:generate`, the `packages/types` build, `tsc --noEmit` and `npm run build` exit 0; `npm test -- --ci`
> 1339 (1331 passed, 8 skipped). operation-service ESLint is N/A (no config, no `lint` script).
> **Unconfirmed / found:** the race did NOT reproduce on this machine (Windows, Node v24.22.3, 12 logical CPUs) before the fix; the diagnosis
> (supertest 7.2.2 `lib/test.js` 61-63 and 141-154) is from reading code, and the green CI run is the only proof. One local pre-fix
> `npm test -- --ci` run failed in two unrelated suites (`correlation-id.middleware.e2e`: worker out of memory; `two-factor.service.spec`:
> libcrypto malloc failure), a local memory-pressure effect with 11 workers; later full runs were green. No product defect was found in
> `users.service.ts` or `two-factor-token.util.ts`. The remote branch was deleted by GitHub on merge; the local branch was removed.

<!-- session 2026-12-17 password-change-attempt-budget -->

> **Password-change attempt budget (2026-12-17, Milestone 1 of 2): pushed (`881b5204`, `aa3a2581`, `9a417ff0`) with Milestone 2 at
> `11ec21ac`, deployed and verified live on Production by Davin the same day.**
> **Needs from Davin:** nothing; the live check is closed in [resolved-waiting-on.md](./resolved-waiting-on.md).
> **Changed & verified:** both stacks give one user 5 current-password attempts per 15 minutes (`password-change:fail:<userId>`),
> then 429 with `Retry-After`; Redis down is 503 and the old password stays. A right current password clears the count before
> anything is written. No migration, variable, dependency, UI or dictionary change. `test:ci` 25351 (25284 passed, 67
> skipped); operation-service 1328 (1320 passed, 8 skipped); both `tsc`, lint and the operation-service build exit 0; 20 of
> 20 mutants killed.
> **Unconfirmed / found:** Davin reported the live check as passed, without detail. `f62d5e95` was already on
> `origin/main` when this was committed. In the operation-service HTTP spec, stubbing `bcrypt.hash` must pass string salts
> through: `bcryptjs.compare` calls it.

<!-- session 2026-12-17 backup-codes-attempt-budget -->

> **Backup-code regeneration attempt budget (2026-12-17): committed on `main` (`3458060a`, `20c37617`), NOT pushed or deployed.**
> **Needs from Davin:** the push (Vercel, `operation-service` and `operation-service-worker` redeploy), then the live check in
> [waiting-on.md](../waiting-on.md).
> **Changed & verified:** both stacks give one user 5 password attempts per 15 minutes (`2fa:backup-codes:fail:<userId>`), then
> 429 with `Retry-After`; Redis down is 503 and the old codes stay valid. One windowed-counter helper per stack serves the
> switch-off and backup-code budgets (and the monolith's payout step-up). No migration, variable, dependency or text change.
> `test:ci` 25333 (25266 passed, 67 skipped); operation-service 1313 (1305 passed, 8 skipped); both `tsc`, lint and the
> operation-service build exit 0; 28 of 28 mutants killed.
> **Unconfirmed / found:** not run against a real Redis or a deployment. `76c788ce` (with the chart link fix `5688ec80`) is on
> `origin/main`, so "NOT pushed" in the entry below is out of date. When the web app forwards to operation-service, the
> `Retry-After` header does not pass through.

<!-- session 2026-12-16 2fa-disable-attempt-budget -->

> **`2fa/disable` attempt budget and the terminal chart link (2026-12-16..17): the budget is LIVE in Production and verified;
> the chart link fix (`5688ec80`) is committed on `main`, NOT pushed.**
> **Done by Davin (live on `a7f10942`, 2026-12-17):** the sixth wrong attempt to switch 2FA off was refused; signed-in
> `/admin/dashboards` and `/usage` showed 0 CSP violations; signed-in PRO `/terminal` showed one `connect-src` violation.
> **Needs from Davin:** the push (only Vercel has code to deploy), then the optional `/terminal` check in
> [waiting-on.md](../waiting-on.md).
> **Changed & verified:** both stacks give one user 5 attempts per 15 minutes (`2fa:disable:fail:<userId>`), then 429; Redis
> down is 503 and 2FA stays on. The PRO `PNG Download` button is now a plain `<a>`, so no prefetch follows its redirect to
> R2. `test:ci` 25313 (25246 passed, 67 skipped), `tsc` and lint exit 0.
> **Unconfirmed / found:** the reset after 15 minutes was not reported; the chart link fix is not checked on a deployment.
> When the web app forwards to operation-service, the `Retry-After` header does not pass through.

<!-- session 2026-12-16 ws-19-postgres-tls -->

> **Verified Postgres TLS, WS-19 (2026-12-16): pushed to `origin/main` (`04c93ed7`, `f83b245b`, `9ed400af`); ACTIVE in Production.**
> **Done by Davin:** `POSTGRES_CA_CERT` set on Vercel Production (`Config`), `operation-service` and its worker (not `money-service`);
> all post-deploy checks clean (his live check). **Next:** only the root CA rotation watch (~2027-12-22,
> [waiting-on.md](../waiting-on.md)).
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

<!-- session 2026-12-16 ws-18-csp-report-only -->

> **Nonce CSP, Report-Only, WS-18 Stage 1 (2026-12-16), on `main`; committed (`6ab9b88c`), NOT pushed or deployed.**
> **Needs from Davin:** the push; then, on the deployment, the DevTools console check of the signed-out and signed-in pages (list in the
> handoff, gitignored security folder). Stage 2 (enforce) is not approved.
> **Changed & verified:** `proxy.ts`, `app/layout.tsx`, new `lib/security/csp.ts`: non-API responses also carry
> `Content-Security-Policy-Report-Only` with a per-request nonce; the enforced policy in `next.config.js` is unchanged, so nothing is blocked.
> No migration, variable, dependency or text change. `test:ci` 25102 (25035 passed, 67 skipped); `tsc` and lint exit 0; 25 of 25 mutants
> killed; local `next build` + headless Chrome: every script tag carries the nonce, 0 violations on 13 public pages.
> **Unconfirmed / found:** signed-in pages, Firefox, Safari, `next dev` and Vercel not run. Stage 2 must keep a static CSP for `/api/**` and
> static image files, which never get the nonce policy. React error #418 on seven public pages in a local build, with and without this
> change; production not checked (waiting-on.md).

<!-- session 2026-12-16 ws-23-chat-socket-session-end -->

> **Support chat ends with the session, WS-23 (2026-12-16), on `main`; committed (`bff94805`), NOT pushed or deployed.**
> **Needs from Davin:** the push; then check the Vercel deploy. The 15-minute server cap needs the paused chat VPS restored from its snapshot and
> the chat stack rebuilt; the smoke test is in the handoff (gitignored security folder).
> **Changed & verified:** the browser closes the chat socket on every sign-out path, on a session end or account switch and on an `/api/` `401`
> (the refresh probe's no-op answer is ignored), and re-opens it only when the user opens the chat or sends; the chat server closes an
> authenticated socket after 15 minutes. No migration, variable, dependency or text change. `test:ci` 25049 (24982 passed, 67 skipped); `tsc`,
> lint, chat server typecheck and build exit 0; 58 of 58 mutants killed; local round trip with a real Socket.IO server 10 of 10.
> **Unconfirmed / found:** the app was not run in a browser and nothing ran on a VPS; a reconnect after a dropped network more than 5 minutes
> after connecting replays the expired token (backlog in waiting-on.md); Davin accepted Deviations 0 to 11.

<!-- session 2026-12-16 ws-8b-two-factor-code-limit -->

> **Two-factor code limit WS-8b (2026-12-16), on `main`; committed (`5f1d9124` operation-service, `2ea4ed44` monolith) and pushed with this entry; money-service untouched.**
> **Needs from Davin:** after Vercel, operation-service and its worker are deployed and checked, the smoke test (order, deviations and handoff are in the
> gitignored security folder): on a test account enter 10 wrong codes over two sign-ins; on a third sign-in the next code is refused.
> **Changed & verified:** wrong two-factor codes are now limited per account (10 in 15 minutes, one shared counter for both stacks); only a right code
> resets it. No migration, variable, dependency or text change. `test:ci` 24965 (24898 passed, 67 skipped), operation-service 1250 (1242 passed,
> 8 skipped); `tsc`, lint, build exit 0; 55 of 55 mutants killed.
> **Unconfirmed / found:** not checked on a deployment, in a browser or against a real Redis; the refusal text says to log in again although the wait can
> be up to 15 minutes.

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

<!-- session 2026-12-15 ws-20-sign-in-second-step -->

> **Sign-in hardening WS-20 (2026-12-15), on `main`; committed and pushed; money-service NOT deployed.**
> **What it does:** an OAuth sign-in to an account that has two-factor authentication now goes through the code step, and an
> admin session needs proof that a code was entered in that session. Every admin signs in once more after the deploy.
> **Needs from Davin:** after Vercel and operation-service are deployed and checked, deploy money-service by hand, last (Railway);
> then the smoke test in the security folder (order, deviations and handoff are there, gitignored). Follow-up WS-21 and WS-22 are drafts.
> **Verified locally:** operation-service 1126 tests (1118 passed, 8 skipped), money-service 1455, `test:ci` 24705 (24638 passed, 67 skipped);
> `tsc`, lint and both service builds exit 0; 52 of 52 hand-made mutants killed. Not checked on a deployment.

<!-- session 2026-12-15 ws-12b-session-hardening -->

> **WS-12b session hardening built locally (2026-12-15), on `main`; committed locally (`8d578ac3`, `d231196f`, `9d26194e`), NOT pushed or deployed.**
> **Needs from Davin:** approve the money-service change; apply the grant migration
> `20261215000000_grant_money_svc_user_sessions` alone (not `migrate deploy`) before money-service deploys; push;
> money-service by hand, last; smoke test. Do not re-run `prisma/roles/roles.sql` on `<PROD_DB>`.
> **Changed & verified:** session and device checks in the monolith, operation-service (HTTP and realtime) and
> money-service; one grant-only migration. 95 of 95 mutants killed; operation-service 1104 tests, money-service 1437, `test:ci` 24577 passed, 0 failed; `tsc`, lint and both service builds exit 0.
> **Unconfirmed / found:** not checked on a deployment. This PC's `node_modules` was behind `main`; synced from the
> offline pnpm store. Details are in the gitignored security folder (order, deviations, handoff).

<!-- session 2026-12-10 session-country -->

> **BI dashboards can place FREE users by country (2026-12-10).** Branch `feat/session-country-fill`, stacked on `feat/tax-exclusive-and-threshold-alerts`.
> **For Davin / counsel:** the privacy page names no country derived from IP, nor its use for regional or tax reporting (`login_history` already stores country, city, region). **Decided by Davin (2026-12-10):** account deletion keeps `user_sessions` (IP, user agent, now country), `login_history` and `security_alerts` rows as evidence for fraud and payment disputes. This overrides the hard-delete line in compliance spec 2.1; do not re-open it without new evidence. No migration; no operation-service deploy.
> **Changed:** `user_sessions.country` (code, `x-vercel-ip-country` only) is written by `startSession()`, `trackSession()`, and by `recordSessionCountry()` from `/api/auth/token-login`, `/api/auth/token-refresh` and the forwarded sessions list, since operation-service never sees the header.
> **No country:** older rows until refreshed (no backfill), older OAuth sessions until the next sign-in, accounts that never signed in.
> **Found:** `login_history.country` holds country names for past web logins and could place existing users (not built). Regional user counts now leave out deleted accounts (`User.deletedAt`; sales figures keep their payments); the other admin dashboards still count them.
> **Verified:** full Jest 757 suites / 24157 tests passed, 67 skipped; `tsc --noEmit` and ESLint on changed files clean. Not checked on a deployment.

<!-- session 2026-12-10 tax-exclusive-threshold-alerts -->

> **Prices exclude tax; VAT threshold alerts (2026-12-10).** Branch `feat/tax-exclusive-and-threshold-alerts`, on top of `feat/phase1-gaps`. Davin's decision: USD 80/120 are tax-exclusive; tax is collected only where registered (never before registration).
> (1) The Regional threshold gauges now count bank-transfer and dLocal `Payment` rows, not Stripe invoices only (`lib/admin/analytics/threshold-sales.ts`).
> (2) `/api/cron/tax-threshold` (daily) mails `ADMIN_NOTIFY_EMAIL` at 60/80/95/100% or a first sale where there is no threshold; state in SystemConfig `tax_threshold_alert_state`. Malaysia was missing from the jurisdiction table and is added (RM 500,000), now 18 rows; every dashboard reads that table. Local-currency receipts count as received; USD sales convert at the live rate plus 5%. FREE users still show under Other Countries (no session write records a country).
> (3) `TaxExcludedNote` on nine price surfaces, 20 languages.
> **For Davin:** `CRON_SECRET`, `ADMIN_NOTIFY_EMAIL`, `RESEND_API_KEY` on Vercel, then Run the cron once; set the live Stripe price to tax-exclusive before the first sale; counsel to read the note. **The transfer flow cannot add VAT yet:** build it before registering in Thailand. Walkthrough: the private `davintrade-ads-strategy/plans/2026-12-10-merge-and-migration-walkthrough.md`.

<!-- session 2026-12-10 wp-b6-phase1-gaps -->

> **WP-B6 (2026-12-10): the planned items B3/P1 had left out.** Branch `feat/phase1-gaps`, stacked on `feat/th-reminders`. (1) A card checkout (both stacks) expires the account's unpaid transfer order. (2) A slip in review for 12 h queues `TRANSFER_REVIEW_OVERDUE`; operation-service mails `ADMIN_NOTIFY_EMAIL` (new on that service). (3) Daily Vercel cron `/api/cron/slip-retention` deletes slip images 90 days after the decision (D12; hash and record stay). (4) Revenue and regional queries count `BANK_TRANSFER`. (5) Billing, cancel, change-plan and the admin user page treat a transfer plan as prepaid ("Renew now" opens `/checkout/transfer`). (6) Admin user page marks a trial excluded from ad-test counts (D17).
> **Not built:** `StartTrialNoCard` (the marketing database's `record_event_v1` definition is not in this repository; `TrialGrant.path = 'no_card'` holds the fact meanwhile); an account with no `TrialGrant` cannot be marked excluded.
> **Also this day:** [PR #575](https://github.com/ripper7375/trading-alerts-saas-public/pull/575) pins Node 24.24.0 (security release) against `main`.
> **For Davin:** set `ADMIN_NOTIFY_EMAIL` on operation-service; `CRON_SECRET` must exist on Vercel; no new migration. The plan of record for the order of work is the private roadmap in `davintrade-ads-strategy/plans/`.
> **Stripe test-clock proof (test mode):** four-month trial, charge and renewal work. Found on `main`: the webhook endpoint sends API `2025-11-17.clover` while the handlers read `2024-11-20.acacia`, so `customer.subscription.updated` writes an invalid date in both stacks; and production `money-service` rejects test-mode deliveries with 400 (signature). Fix awaits Davin.
> **Verified:** see the PR for suite totals.

<!-- session 2026-12-12 wp-b3-transfer-review -->

> **WP-B3 (2026-12-12): transfer review, approval, refund, receipts, expiry.** Branch `feat/th-transfer-review`, stacked on `feat/th-transfer-orders`. `lib/transfer/review.ts` (one transaction each, conditional update): approve needs amount >= order (overpay reported), a unique bank reference, no LIVE card subscription; period = max(now, trial end, prepaid expiry) in calendar months; transfer before trial end = +1 month once per user; writes Payment, Subscription (BANK_TRANSFER), tier, outbox, notification. Reject needs a reason. Refund takes back the months bought and ends access only when none remain; a customer now on a card plan is untouched.
> Admin: `/admin/payments/transfers` (+ nav), `GET /api/admin/transfers`, `/slip`, `/approve`, `/reject`, `/refund`, `/export` (CSV, formula cells defused). Transfers appear in invoices with a PDF receipt (seller DavinTrade LLC, payee name). Admin e-mail on upload (`ADMIN_NOTIFY_EMAIL`).
> money-service: hourly `expire-transfer-orders`; the trial expiry job skips a user with a slip in review < 24 h (D11); `TransferOrder` mirrored.
> **Deviation from the plan:** approval clears a DEAD `stripeSubscriptionId` (plan said Stripe fields untouched): the prepaid crons skip any row holding one, so a lapsed card customer would have stayed PRO for ever.
> **For Davin:** deploy money-service with the schema applied (`TransferOrder` migration from B2); no new migration. Set `ADMIN_NOTIFY_EMAIL`. Do one full dry run (order, slip, approve, refund) on staging before real money.
> **Not done on purpose:** reminders and the card-cancel bonus (WP-B4/B5); a 2FA step-up for approvals (admins already need 2FA).
> **Verified:** see the PR for suite totals; `tsc`, ESLint clean.

<!-- session 2026-12-12 wp-b2-transfer-orders -->

> **WP-B2 (2026-12-12): Thai bank-transfer orders, PromptPay QR, slip upload.** Branch `feat/th-transfer-orders`, stacked on `feat/th-line-trial-routes`. New `TransferOrder` table (every B3 column included, so B3 needs no second migration).
> `lib/transfer/`: PromptPay payload (CRC-16/CCITT-FALSE vector + independent TLV reader; tags ascending), baht quote (USD SystemConfig price x LIVE rate, rounded up, a fallback table refuses), slip check (JPEG/PNG/WebP by content, <= 4 MB, SHA-256 unique), order service (one open order per user; slip stored in the private R2 bucket BEFORE the order moves to review),
> customer view (names DavinTrade LLC and the payee name first; QR and bank details only while AWAITING_SLIP). Routes: `GET /api/payments/transfer` ({available}), `POST .../orders`, `GET .../orders/{ref}`, `POST .../orders/{ref}/slip`; all plain 404 to anyone who may not use transfer or does not own the order. Pages `/checkout/transfer` and `/checkout/transfer/{ref}` (pixel-free), a link under the card button.
> 22 keys x 20 dictionaries. Everything stays off until `TH_TRANSFER_ENABLED=true`.
> **For Davin:** apply `prisma/migrations/20261212000000_add_transfer_order`; set `TH_TRANSFER_PROMPTPAY_ID`, `TH_TRANSFER_PAYEE_NAME` (+ optional bank trio) on the web app; the R2 bucket needs write access for the existing R2 credentials; **scan the QR with a real banking app before anything else** (no unit test proves a bank accepts it); ask the bank whether a bill-payment QR with Ref1 exists (a personal QR does not carry our reference); accountant and lawyer before the first real payment.
> **Not done on purpose (WP-B3):** admin queue, approval/reject/refund, receipts, CSV, the admin e-mail on upload, the order-expiry job (an unpaid order already READS as EXPIRED), D11 "pending slip keeps PRO". money-service has no `TransferOrder` mirror yet (monolith-only in B2, as in B1).
> **Verified:** monolith tests, `tsc`, ESLint clean; see the PR for totals.

<!-- session 2026-12-08 ta-p9-p10-p11-reviewed -->

> **Ad-hoc orders TA-P9, TA-P10 & TA-P11 (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): Q3 public/workspace product-truth cleanup + operation-service price-alert notification fix BUILT & REVIEWED_PASS locally (uncommitted, not deployed). Reports: `TA-P9`, `TA-P10`, `TA-P11`.**
> **Verified:** TA-P9 (`21` suites / `573` tests + `tsc`), TA-P10 (`19` suites / `449` tests + `tsc`), TA-P11 (`4` specs / `75` tests + `tsc` + 20/20 throwaway-Postgres race proof), and Antigravity offline browser verification on `127.0.0.1:3111` (`/`, `/about`, `/blog`, `/docs`, `/help`, `/pricing`, `/privacy` at `1440x900`, `390x844`, and `ar` RTL).
> **Open / before deploy:** Do not ship `DavinTrade LLC` footer/`/privacy` strings before US LLC formation; counsel review on `/terms`, `/disclaimer`, `/privacy` (Gate A #3); deploy TA-P11 from clean `origin/main` worktree; minor follow-ups (`marketing-navbar.tsx:85` `ar` `space-x-6` zero-gap, `chat-sidebar.tsx:95` hard-coded `unreadAlertsCount = 3`, `notification-list.tsx:362` Undo, empty `/xaux-vs-usdx` hero link).

<!-- session 2026-12-08 ta-p8-free-comparison-modal -->

> **Ad-hoc order TA-P8 (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): a once-per-browser
> Free-vs-PRO comparison on `/free` for `/terminal-ads` visitors is BUILT locally, uncommitted. Report:
> `TA-P8-report.md`.**
> **Needs from Davin:** Antigravity review. D-1..D-4 (unsupported claims dropped or gated) accepted 2026-12-08.
> **Changed & verified:** `tsc` 0, lint 0 errors, full Jest 0 (700 suites, 23,162), build 0; browser at 1440x900 in `th`,
> `en` (light, dark) and `ar`, with a made-up local session and the data stores off.
> **Unconfirmed / found:** stale claims remain in `alerts.upgrade_hero_desc`, `ProUpgradeModal` and the guide's plans
> answer (F-1, F-2); `/privacy` does not name the new `localStorage` key (F-3).

<!-- session 2026-12-08 ta-p7-preview-polish -->

> **Ad-hoc order TA-P7 (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): `/terminal-ads`
> preview polish (7-day PRO trial fallback, streamed answers, periodic `WARNING:` balloon, middle-top countdown) is BUILT
> locally, uncommitted. Report: `TA-P7-report.md`.**
> **Needs from Davin:** nothing blocking. Antigravity reviewed TA-P7 PASS and Davin kept the 64 px strip in
> `trading-workspace.tsx` (D-1). Gate A #3 tracks the trial CTA destination (F-1), native review (F-2), German tone (F-3).
> **Changed & verified:** `tsc` 0, lint 0 errors, `test:ci` 0 (696 suites, 23,039), build 0, operating docs pass; browser at
> 1440x900 in `en`, `th` and Arabic (`/ae/`).
> **Unconfirmed / found:** `/ar/` is not a route; 18 translations are unreviewed drafts; no screen reader, Safari or Firefox.

<!-- session 2026-12-08 ta-t5-subscribe-cascade -->

> **Ad-hoc order TA-T5 (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): server-side
> `Subscribe` CAPI, the account-deletion cascade and `StartTrial` without a value are BUILT locally, uncommitted. Report:
> `TA-T5-report.md`.**
> **Needs from Davin:** F-1 live Meta test (`website` kept) once the DavinTrade LLC Pixel/token exist; Antigravity review; counsel
> on per-browser withdrawal (F-4); the release checklist in report §6.
> **Changed & verified:** `.app`, `davintrade-dot-com/web` (gitignored), `money-service`, `operation-service`. `tsc` 0, lint 0 errors, `test:ci` 0 (696 suites, 22,988), build 0,
> web 321 (local PostgreSQL 18), `operation-service` 1,004, `money-service` 1,319; local end-to-end passed.
> **Unconfirmed / found:** Meta, Neon, Railway and Stripe. A failed `Subscribe` send is never retried (F-2).

<!-- session 2026-12-08 ta-t4-preview-events -->

> **Ad-hoc order TA-T4 (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): preview events,
> `HighIntentVisitor` and server-verified `StartTrial` (read-only on billing) are BUILT locally, uncommitted. Report:
> `TA-T4-report.md`.**
> **Needs from Davin:** Antigravity review; whether `StartTrial` should carry the plan price as `value` (F-3); counsel on
> `/privacy` (F-2); the TA-T1 production steps and the Meta secrets.
> **Changed & verified:** `tsc` 0, lint 0 errors, `test:ci` 0 (696 suites, 22,988 tests; 3 suites skipped), local build 0,
> SQL replay on PGlite, browser: nothing before consent or after Reject; one id for Pixel and server after Accept.
> **Unconfirmed / found:** Meta Test Events, Neon rows and `StartTrial` with a real Stripe test trial in a browser.

<!-- session 2026-12-07 ta-t3-tracking -->

> **Ad-hoc order TA-T3 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the consented Meta Pixel,
> `/api/tracking/event` and `/identify`, server CAPI and the retry cron are BUILT locally, uncommitted. Report:
> `TA-T3-report.md`.**
> **Needs from Davin:** Antigravity review; the TA-T1 production steps; Pixel ID, CAPI token and `MARKETING_DB_INGEST_URL`
> on Vercel; counsel to confirm `/privacy` covers page views (consented `PageView` added 2026-12-08, your decision).
> **Changed & verified:** `tsc` 0, lint 0 errors, `test:ci` 0 (693 suites, 22,913 tests; 3 suites skipped), local build 0,
> browser: nothing from Meta before consent, after Reject or on token pages. TA-T4 must widen the client event list.
> **Unconfirmed / found:** Meta Test Events, Neon rows and the Vercel cron wait for the secrets.

<!-- session 2026-12-07 q3-email-pro6-removal -->

> **Ad-hoc Q3 cleanup (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the unbuilt "Priority
> Support & Data Export" PRO line (`subscription.pro6`) is removed from the subscription confirmation e-mail in both mirrors,
> uncommitted. Nothing was committed, pushed or deployed.**
> **Needs from Davin:** review, then your yes to commit; the e-mail changes only after a deploy.
> **Changed & verified:** `templates.ts` and 18 `messages/*.ts` in `lib/email/i18n/` and `operation-service/src/email/i18n/`
> (`en-GB` never held the key), plus negative truth tests in `templates.test.ts` and `email-localized.spec.ts`. Root `tsc` 0,
> lint 0 errors (5 warnings), `test:ci` 0 (679 suites, 22,573 tests; 3 suites skipped), `operation-service` `src/email` 59/59
> and its `tsc` 0, prettier clean with `--end-of-line auto`.
> **Unconfirmed / found:** the local `operation-service` Prisma client was stale (no `sessionVersion`); regenerated.

<!-- session 2026-12-07 ta-t1-marketing-ingest -->

> **Ad-hoc order TA-T1 / `.com` M1.5a (2026-12-07): the marketing schema, 4 `SECURITY DEFINER` ingestion functions and the
> `app_ingest` role are BUILT in `davintrade-dot-com/web/` (private repo, ignored here) and verified on the Neon `dev`
> branch only. Nothing was committed, pushed or deployed. Report:
> `TA-T1-report.md`.**
> **Needs from Davin:** Antigravity review; commit `web/` from the machine that has its `.git`; apply the migration to
> production Neon; set the `app_ingest` password; add `MARKETING_DB_INGEST_URL` to `.app` on Vercel.
> **Changed & verified:** `web/` type-check, lint, format 0; 296 tests with the 44 contract tests (252 without them);
> no schema drift; parent `tsc` 0 and no `web/` file in this repo's `git status`. No `davintrade.app` code changed.
> **Unconfirmed / found:** `pnpm build` fails in this machine's copy of `web/` (no `.git`, Tailwind over-scans; a copy with
> `.git` builds); one new audit finding in the Prisma CLI chain (`effect`, high).

<!-- session 2026-12-07 ta-p5-explore-sheets -->

> **Ad-hoc order TA-P5 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the sidebar of
> `/terminal-ads` is BUILT locally and uncommitted (Dashboard, Alerts, Notifications open preview sheets; Guest + Sign in
> footer; no protected link; no support-chat socket on the ad routes, which closes TA-P4 F-1). Nothing was committed, pushed
> or deployed. Report: `TA-P5-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit; before Gate A, replace the dashboard screenshot or fix
> its source: `API Usage 42/60` and `Chart Views 156` are hardcoded in `app/dashboard/page.tsx`.
> **Changed & verified:** `components/ads/explore-sheet.tsx`, `public/ads/terminal/`, `chat-sidebar.tsx`,
> `mobile-presentation-layout.tsx`, `chat-context.tsx`, 11 keys in 19 dictionaries. `tsc` 0, lint 0 errors, `test:ci` 0
> (678 suites, 22,508 tests), i18n and prettier clean. Browser (1440x900, 390x844 en and ar): sheets load, zero
> `/api/chat/token`, `wss://` or 4xx on the ad route.
> **Unconfirmed / found:** also hid the two `/pro/` links the order did not name; real phones and in-app browsers untested.

<!-- session 2026-12-07 ta-p4-guided-chat -->

> **Ad-hoc order TA-P4 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the guided chat on
> `/terminal-ads` is BUILT locally and uncommitted (800 ms typing indicator, auto-typed welcome, 4 chips, free-text matcher over
> 6 curated answers, fallback + Create free account link; `TERMINAL_ADS_LIVE_AI` flag present and always false). Zero network
> calls from the chat. Nothing was committed, pushed or deployed. Report:
> `TA-P4-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit; native and counsel review of the 28 new `terminalAds.guide.*`
> keys in 17 languages (including the keyword lists) before Gate A.
> **Changed & verified:** `lib/ads/live-ai-flag.ts`, `lib/ads/guided-chat.ts`, `components/ads/guided-chat-panel.tsx`,
> `preview-signal.ts`, `PreviewLifecycle`, `TradingWorkspace` and `MobileWorkspaceBody` (guide replaces `ChatPanel` in
> `presentationMode`), `app/terminal-ads/page.tsx`, 19 dictionaries, one line in the `lib/reply` importer allow-list test.
> `tsc` 0, lint 0 errors, `test:ci` 0 (673 suites, 22,434 tests), i18n tests and script 0, prettier clean. Browser (1440x900,
> 390x844 en and ar): welcome visible without scrolling (`scrollHeight` 844), zero requests and zero 4xx from the chat.
> **Unconfirmed / found:** the page itself still opens `GET /api/chat/token` and a failing `wss://chat-api...` socket from
> `lib/socket-client.ts` (not the chat; report F-1); the browser run caught and fixed a page-scroll bug (hidden text escaping the thread).

<!-- session 2026-12-07 ta-p3-preview-lifecycle -->

> **Ad-hoc order TA-P3 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the 5-minute preview on
> `/terminal-ads` is BUILT locally and uncommitted (entry modal, countdown chip, 1-minute toast, end modal, `/login` banner,
> quota page, `dt_tads_used` cookie + middleware rewrite, `localStorage` fallback). Nothing was committed, pushed or
> deployed. Report: `TA-P3-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit; counsel and native review of the 28 new
> `terminalAds.*` keys (17 languages) before Gate A.
> **Changed & verified:** `lib/ads/preview-*.ts`, `components/ads/*`, `app/api/ads/preview/used`, `app/terminal-ads/preview-used`,
> `middleware.ts` (`/terminal-ads` branch only), login banner, Support Centre hidden on the ad routes, 28 keys in all 19
> dictionaries. `tsc` 0, lint 0 errors, `test:ci` 0 (667 suites, 22,239 tests), i18n tests and script 0, prettier clean.
> Browser (1440x900, 390x844 en and ar): full loop, quota rewrite (URL unchanged), `/th` prefix, `localStorage` fallback, zero 4xx.
> **Unconfirmed / found:** chip sits at 46 px on >= 768 px to clear Panel D's header button; `middleware.ts` is deprecated in
> Next 16 (`proxy.ts`); a cold dev start can 500 once (stale Turbopack), a reload fixes it.

<!-- session 2026-12-07 ta-x1-trial-eligibility -->

> **Ad-hoc money order TA-X1 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the 7-day trial is now
> single-use on BOTH checkout paths and BUILT locally, uncommitted. Nothing was committed, pushed or deployed; no Stripe,
> Prisma or env change. Report: `TA-X1-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit (money change; deploy is a separate decision).
> **Changed & verified:** `createCheckoutSession` takes `eligibleForTrial` (default `false`) in `lib/stripe/stripe.ts` and
> `money-service/.../stripe.service.ts`; the route and controller derive it (`!hasUsedFreeTrial`, monolith also
> `!hasUsedStripeTrial`, no prior Subscription row, user found). Monolith `tsc` 0, lint 0 errors, `test:ci` 0 (662 suites,
> 22,163 tests), prettier clean; money-service (scratch copy) `tsc` 0, Jest 82 suites / 1,319 tests, `nest build` 0.
> Mutation check caught in both paths.
> **Unconfirmed / found:** `hasUsedStripeTrial` is absent from money-service's schema and never set `true` anywhere; money-service
> has no lint script; its checks need a scratch copy (no `node_modules` here).

<!-- session 2026-12-07 ta-p2-terminal-ads-mobile -->

> **Ad-hoc order TA-P2 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): `/terminal-ads` below 768 px
> is BUILT locally and uncommitted (`Chart over Chat` + `Chart + AI` / `Market context` / `Menu` tab bar); desktop is
> unchanged. Nothing was committed, pushed or deployed. Report:
> `TA-P2-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit; decide what the Support Centre button does on this route
> (report F-2); say when P3 (countdown chip, modals) may start.
> **Changed & verified:** opt-in `mobilePresentationLayout` on `TradingWorkspace`; new `components/workspace/mobile-*.tsx`,
> `use-below-md.ts`, `workspace-charts.tsx`; `MtfStackedCharts` `layout='upper-only'`; 6 `terminalAds.mobile.*` keys in all 19
> dictionaries. `tsc` 0, lint 0, `test:ci` 0 (661 suites, 22,154 tests), i18n tests and script 0, prettier clean. Browser
> signed out: 390x844 en and ar (chart 52svh + chat visible, no scroll, tabs, Menu sheet, zero 4xx), 1440x900 4 panels as before.
> **Unconfirmed / found:** the global Support Centre button was lifted above the tab bar (one class in `floating-chat-trigger.tsx`);
> a dev-server locale flake showed English once in ar (existing, also on `/pricing`).

<!-- session 2026-12-07 ta-p1-terminal-ads-desktop -->

> **Ad-hoc order TA-P1 (2026-12-07), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the signed-out desktop
> route `/terminal-ads` is BUILT locally and uncommitted; nothing was committed, pushed or deployed. Report:
> `TA-P1-report.md`.**
> **Needs from Davin:** Antigravity review, then your yes to commit; decide the real XAUUSD export that replaces the
> generated snapshot before Gate A (report F-1); say when P2 (mobile) may start.
> **Changed & verified:** new `app/terminal-ads/`, `lib/ads/`, `components/workspace/presentation-context.tsx`; additive
> `presentationMode` plumbing in the workspace, charts, market hooks and sidebar (off by default). `tsc` 0, lint 0,
> `test:ci` 0 (660 suites passed, 22,141 tests), the two i18n tests and the coverage script 0, prettier clean. Browser
> 1440x900 signed out: HTTP 200, `noindex`, zero 4xx responses, PRO charts with M5 overlay; `/terminal` and `/free` still 307.
> **Unconfirmed / found:** prices are seed-generated (F-1); chart event lines may sit off screen (F-2); a first-load
> hydration warning appeared once when cookie and `localStorage` languages differed (F-3, existing mechanism).

<!-- session 2026-12-01 zoom-h1h4-gate-g-c -->

> **Ad-hoc session (2026-12-01), branch `docs/zoom-h1-h4-phase-b-c` (from `cbee4ab6`): ZOOM-H1H4 Gate G-C is PASSED
> and the Phase B and C records go to `main` by a documentation-only pull request. Phase D is BLOCKED by `D7`. Details
> in section 12 of the [handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** approve the merge of that pull request. Phase D needs all of: the Thai Windows VPS collector
> resumed, SQL 3 showing a live `M15` bar opened less than 30 minutes before, and your explicit yes.
> **Changed & verified:** documents only (handoff and `.claude/state/`); no product code, Vercel, database or dashboard
> change. Davin, signed in on `www.davintrade.app`: no Zoom menu, `M15 - M5` as before. `origin/main` was still
> `cbee4ab6` after a fetch.
> **Unconfirmed / found:** the Executor saw no signed-in Production page or candle answer; Production candle freshness
> was not measured (SQL 3 not run).

<!-- session 2026-12-01 zoom-h1h4-phase-c -->

> **Ad-hoc session (2026-12-01), ZOOM-H1H4 Phase C: [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557) is merged to `main`
> (`cbee4ab6`) and Production is verified signed out; Gate G-C waits for Davin. Details in section 12 of the
> [handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** check Production signed in (no Zoom menu, `M15 - M5` as before) and accept Gate G-C; say how
> the Phase B and C documents get committed (still uncommitted in the worktree). Phase D needs live candles (`D7`)
> and its own yes.
> **Changed & verified:** the merge, then documents. `main` checks: 26 success, 1 expected failure (migration
> `20261114000000` is not on Production; left so). Vercel `dpl_3MWPiM9TmM8WfNaHE1FyPza93tfd` Ready; signed out `/`
> 200, `/free` and `/terminal` 307, `H1` candles 401, `/dev/workspace` 404; `CHART_ZOOM_ENABLED` set for Preview
> only; no error log line on the new deployment.
> **Unconfirmed / found:** no signed-in Production page or candle answer; GitHub rejected the short SHA in the
> merge command, so the full SHA of the same commit was used; no Railway service redeployed.

<!-- session 2026-12-08 ta-p12-pre-ads-ui-polish -->

> **Ad-hoc order TA-P12 + End-modal 45s tweak (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): Arabic navbar spacing (`marketing-navbar.tsx:55,85,183` `gap-3`/`gap-6`), fake `3` alerts badge removal (`chat-sidebar.tsx:95,165,295`), and `PREVIEW_REDIRECT_SECONDS = 45` (`lib/ads/preview-clock.ts:23`) are BUILT & REVIEWED_PASS locally, uncommitted. Report: `TA-P12-report.md`.**
> **Verified:** `TA-P12` `6` suites / `129` tests, then after 45s tweak `17` suites / `537` tests (`__tests__/lib/ads/` + `__tests__/components/ads/`), `eslint` 0, `tsc` 0, `npm run build` 0 (`next-env.d.ts` clean), `check-operating-docs.mjs` PASS (53 files); `localhost:3000` stopped cleanly.
> **Position at EOD:** All planned local ad-preview & Q3 code work (`TA-P1..P5`, `P7..P12`, `T1..T5`, `L1`, `X1`) is `REVIEWED_PASS` uncommitted; next gates are Gate A #3 (native/counsel review), US LLC + Stripe US (`X2`) + Meta `DavinTrade LLC` portfolio, and staged commit/PR/deploy (`operation-service`, `money-service`, `.app` before `.com`).

<!-- session 2026-12-09 phase1-app-changes-plan -->

> **Phase 1 app changes (2026-12-09), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the Phase 0 plan
> (pricing, payment and notification changes) is APPROVED by Davin; nothing is built. The affiliate program is to be
> hidden for Phase 1. Private plan, gitignored: `davintrade-ads-strategy/plans/` (dated 2026-12-09).**
> **Needs from Davin:** land the uncommitted `TA-*` work first (same files); a LINE Developers channel; accountant and
> lawyer advice before any real transfer payment.
> **WP-0 (landing the `TA-*` work):** pull request 563 is open, branch `feat/terminal-ads-preview-tracking-trial-guard`, six commits, full local checks green,
> CI running; not merged. The company name and address in the footer and `/privacy` were left out on purpose (uncommitted local change) until the company exists.
> **WP-AF (affiliate neutral at 0%):** branch `feat/affiliate-neutral-at-zero`, stacked on that pull request. The SystemConfig discount and commission are a ceiling on
> every code (both stacks); public pages stop advertising the program while both are 0 (it still works by link). Davin sets the two rates himself; until then nothing changes.
> **Changed:** private-folder entries in `.gitignore`; no schema or setting.
> **Unconfirmed:** the live Stripe subscription count (read blocked by the permission check) and per-key price rows.

<!-- session 2026-12-09 wp-a1-four-month-money-core -->

> **WP-A1 (2026-12-09): four-month card plan in the money core, no public change.** Branch `feat/four-month-money-core`, stacked on
> `feat/affiliate-neutral-at-zero`. One cadence table (`lib/billing/plan-cadence.ts`, byte copy `money-service/src/stripe/plan-cadence.ts`);
> `invoicePlan()` now returns `{planType, months, listPriceUsd}`; webhooks, MRR, commission months (`four_month` = 4), `planTypeForInterval(interval, count)`,
> e-mail period and the outbox consumer know `FOUR_MONTH`; SystemConfig key `affiliate_four_month_price` is READ (default 80, no row needed, no admin field yet).
> **Deviation:** no `Invoice` columns added (nothing reads them yet; a column the webhook writes before Davin applies the schema would break the webhook). They come with WP-P1/B.
> **Verified:** monolith `test:ci` 23,461 passed, `tsc` 0, `eslint` 0, `build` ok; money-service 1,335 and operation-service 1,023 tests, builds ok.
> **Next:** WP-A2 (checkout, change-plan, dLocal closure, behind `PRICING_V2_ENABLED`, admin field for the key).

<!-- session 2026-12-09 wp-a2-pricing-v2-flag -->

> **WP-A2 (2026-12-09): `PRICING_V2_ENABLED`, default off.** Branch `feat/four-month-checkout`, stacked on `feat/four-month-money-core`. Flag on (set the SAME value on the web app
> AND money-service): checkout sells `four_month` and `yearly` only (`400 PLAN_NOT_AVAILABLE` otherwise), both `dlocal/create` routes answer `410`, no `renew_now`, no switch to monthly.
> Flag off = today's behaviour. Admin field and public config carry the four-month price (`/api/config/affiliate` adds `fourMonthPrice`, `publicPlans`).
> **Not done on purpose:** yearly -> four-month at renewal (schedule) is split out (not needed to sell); the Stripe test-clock run (trial -> charge -> renewal -> receipt -> MRR) needs Davin's test-mode keys.
> **Verified:** monolith `test:ci` 23,510 passed, `tsc`/`eslint`/`build` clean; money-service 1,350 passed, builds.

<!-- session 2026-12-09 wp-a3-public-surfaces -->

> **WP-A3 (2026-12-09): public pricing surfaces follow the server flag.** Branch `feat/four-month-public-surfaces`, stacked on `feat/four-month-checkout`. One hook answer (`useAffiliateConfig`: `publicPlans`, `fourMonthPrice`, `pricingV2`,
> flag-aware `annualSavingsPercent` = yearly vs three 4-month periods) feeds `/pricing`, landing, card checkout (4-month/annual, `?billing=four_month`), upgrade nudges, post-preview modal, billing and settings pages;
> dLocal choice and `/checkout/dlocal` redirect to card checkout while the flag is on. 11 new keys x 20 dictionaries (+ the terms billing sentence, server-side flag). Flag off = unchanged.
> **For Davin:** the Terms sentence changed (every four months or every year); have counsel read it and decide whether "Last Revised" moves. The change-plan page (yearly -> 4-month at renewal) is untouched on purpose.
> **Verified:** monolith `test:ci` green after one pinned-key fix, `tsc`/`eslint`/`build` clean.

<!-- session 2026-12-09 wp-p1-prepaid-neutral -->

> **WP-P1 (2026-12-09): provider-neutral prepaid plans.** Branch `feat/prepaid-provider-neutral`, stacked on `feat/four-month-public-surfaces`. New import-free `lib/billing/prepaid.ts` (byte copy in money-service) decides what a prepaid row is:
> a `dLocalPaymentId` (DLOCAL, as before) or a `billingProvider` of BANK_TRANSFER/SKRILL on a row with NO Stripe subscription. Both crons (reminder, downgrade) and `currentExpiryOf` use it; a live card subscriber is never downgraded.
> `providerOf`/`allowedActionsOf` know the new providers (bank transfer gets `renew_now`, not closed by the flag); a card checkout now clears every prepaid column on the reused row; dLocal completion stamps `Payment.paidAt`.
> **For Davin: apply `prisma/migrations/20261210000000_add_prepaid_provider_fields` BEFORE deploying money-service and the monolith** (7 nullable columns; header has the pre-check and rollback). The Executor did not apply it.
> **Not done on purpose (comes with WP-B):** billing/cancel/change-plan pages and invoice list still branch on `provider === 'DLOCAL'` only; invoices/receipts and revenue SQL for non-dLocal payments; writing `billingProvider` (nothing writes it yet).
> **Verified:** monolith `test:ci`, money-service 1,351 and operation-service 1,023 passed, `tsc`/`eslint` clean.

<!-- session 2026-12-09 wp-b1a-trial-records -->

> **WP-B1a (2026-12-09): the records and rules behind the single-use trial.** Branch `feat/th-trial-identity`, stacked on `feat/prepaid-provider-neutral`. New `TrialGrant` (one per user, `card`|`no_card`) and `VerifiedIdentity`
> (keyed HMAC of a LINE subject, unique, no FK so deleting an account cannot erase it). `lib/trial/`: `trustedCountry` (ONLY `x-vercel-ip-country`; `cf-ipcountry` and `x-country-code` are ignored),
> `hashIdentity`, `startNoCardTrial` (one transaction; refusals roll back; no Subscription row), `isThTransferEnabled`. A card checkout marks the session `trial=1` and both webhooks upsert the grant.
> money-service gets an hourly `expire-no-card-trials` job (PRO + ACTIVE + past `trialEndDate`, no Subscription row, conditional write). Nothing user-facing yet.
> **For Davin: apply `prisma/migrations/20261211000000_add_trial_grant_and_identity` BEFORE deploying** (the card webhook now writes `TrialGrant`), and set `TRIAL_IDENTITY_HMAC_KEY` (>= 32 random chars, never rotate) on the web app.
> **Deviation from D16:** the trial start lives in the monolith, not money-service: eligibility needs a header only the monolith sees and no monolith -> money-service service credential exists. It writes no Subscription or payment. Inventing that credential is an auth change, so it stays for Davin.
> **Not done on purpose (WP-B1b):** LINE Login routes (needs a LINE Developers channel from Davin), the no-card button and billing state, `StartTrialNoCard` event, pixel-privacy paths for the callback. Not done: nulling `VerifiedIdentity.userId` when the deletion worker runs (privacy decision for Davin).
> **Verified:** monolith `test:ci`, money-service 1,369 and operation-service 1,023 passed, `tsc` clean in both.

<!-- session 2026-12-10 wp-b1b-line-trial -->

> **WP-B1b (2026-12-10): LINE Login and the no-card trial surfaces.** Branch `feat/th-line-trial-routes`, stacked on `feat/th-trial-identity`. `lib/trial/line-login.ts` (HMAC-signed flow cookie binding state+nonce+user, `openid` scope only,
> ID token verified by LINE then audience/issuer/expiry/subject/nonce re-checked, errors never carry the secret). Routes: `GET /api/trial/no-card` (`{available}`, never a reason), `POST .../line/start` (plain 404 unless available),
> `GET .../line/callback` (always redirects to `/settings/billing?trial=started|refused|cancelled|error`, no `code`/`state` in the URL). UI: "No card?" block under the Stripe button (renders only on a server yes),
> outcome notice and a "trial ends on {date}" banner on the billing page; `GET /api/subscription` adds `trial.endsAt`. 7 keys x 20 dictionaries. `/api/trial` is pixel-free. Everything stays off until `TH_TRANSFER_ENABLED=true`.
> **For Davin before it can work:** a LINE Developers LINE Login channel; set `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`, `NEXT_PUBLIC_APP_URL`, and register `<APP_URL>/api/trial/no-card/line/callback` as the channel's callback URL. Tested only against a fake LINE: do one real run on staging first.
> **Not done on purpose:** `StartTrialNoCard` (the marketing-DB function `record_event_v1` was never read and probably rejects unknown names, so adding it blind could break tracking); a Thai-language review of the 7 new strings by a native reader.
> **Verified:** monolith tests, `tsc`, ESLint clean; see the PR for suite totals.

<!-- session 2026-12-10 wp-b4-reminders-copy -->

> **WP-B4 (2026-12-10): payment reminders, Thai ad wording, legal paragraphs.** Branch `feat/th-reminders`, stacked on `feat/th-transfer-review`. money-service hourly `send-payment-reminders` (`40 * * * *`): Day 5 (72 h left) and Day 7 (24 h left, none under 6 h) of a no-card trial; 7 and 3 days before a BANK_TRANSFER period expires; nothing while a slip is in review. `ReminderSend` (unique user, kind, period end) and the outbox event are written in one transaction.
> operation-service sends the e-mail in the reader's language, then writes the in-app notice; a reminder past its date is skipped. Links go to `/checkout/transfer` (live amount and payee notice), never a QR image.
> Copy, all behind `TH_TRANSFER_ENABLED`: ad pages and `/free` comparison word the trial without a card for a visitor in Thailand (decided server-side in the two layouts, no request); `/terms` and `/privacy` add the bank-transfer, no-card trial, LINE and slip paragraphs. The TA-P10 claims guard now ignores only that flag's block.
> **For Davin:** apply `prisma/migrations/20261213000000_add_reminder_send` (after the three earlier ones); set `TH_TRANSFER_ENABLED` on money-service too; deploy money-service and operation-service. **Counsel must read the new `/terms` and `/privacy` paragraphs** (no refund or slip-retention wording was invented). Real-money transfer test.
> **Not done:** renewal reminders for old dLocal rows; native read of the new translations.
> **Verified:** see the PR for suite totals.

<!-- session 2026-12-21 pro-countdown-push -->

> **PRO countdown, Phase 3: push (2026-12-21): built and verified; committed on branch `feat/pro-countdown-meter` (Plan 5); not pushed, not merged. All three phases (Plans 1 to 5) are now built; none is open to users.**
> **Needs from Davin (whole feature):** (1) merge **Plan 1 first and deploy money-service** (the hourly plan check the meter's "PRO stays on until about HH:MM" line assumes), deploy **operation-service** (Plan 5 adds the emitter; either order with the monolith is safe), then the monolith; the Executor never deploys; (2) before opening the meter: run `e2e/tests/pro-countdown.spec.ts` and the manual checks (Phase 1: 10 points, in the rotated 2026-12-21 `pro-countdown-meter` entry of `history/2026-12-sessions.md`; Phase 2: see the entry below; Phase 3: the two-tab check below) with a seeded dev user; (3) confirm **Agreement clause 8.2** for showing the last four characters of a redeemed code to its owner; (4) the 18 translations (14 keys) are drafts; (5) done 2026-12-21 on Davin's word: the other 402 untracked stale compiled `*.js`/`*.js.map` files under `money-service/src` were deleted (each had a source sibling, none tracked or referenced); the money-service suite is green without `--moduleFileExtensions` (92 suites, 1690 tests) and `tsc` is clean; (6) local `main` was 7 commits behind `origin/main` and the Phase 1 test merge was clean: re-check before merging (all 20 dictionaries changed there). Davin confirmed on 2026-12-21 that `OUTBOX_PUBLISHER_ENABLED=true` on the money-service Railway service.
> **Changed & verified:** operation-service: `src/realtime/pro-time-signal.ts` (channel `pro-time:changed`, event `pro_time_changed`, publish and parse), `realtime.gateway.ts` (a second `subscribe` and `deliverProTimeChanged`; handshake, auth, rooms and the alerts path untouched), `outbox-consumer.service.ts` (a no-data signal for `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED`, before any payload check, claim or e-mail work, not awaited, failures only logged); all three diffs are insertions only and every existing test passes unedited. Monolith: `hooks/use-realtime-socket.ts` (optional `onProTimeChanged`), `components/usage/pro-time-push-bridge.tsx` (renders nothing, mounted only with `push`), `wake()` in `use-pro-countdown.ts`, `push` prop in `pro-plan-countdown.tsx`, `isProCountdownPushEnabled` (`PRO_COUNTDOWN_PUSH_ENABLED`, off only when exactly `false`) in `read.ts`, the page passes it. Totals: operation-service 82 suites passed + 1 skipped, 1369 tests passed + 8 skipped (baseline 81 and 1347), `tsc` 0; monolith `test:ci` 870 suites passed, 1 failed (the pre-existing `__tests__/lib/reseller/application-flow.test.ts`), 3 skipped; 26866 tests passed, 19 failed, 67 skipped; `tsc` 0, eslint 0, Prettier clean, `npm run build` exit 0.
> **Rulings:** a burst of signals when the 5 s gap allows makes one call now and at most one follow-up (not exactly one): a signal that lands during a call cannot know the call already saw the new state; a burst inside the gap makes exactly one call at its end.
> **Manual check (Davin, dev environment, operation-service deployed, seeded dev user on a code plan):** (1) open `/usage` in tab A, redeem a code in tab B: the chip and the new history row appear in about 3 to 10 s; (2) set `PRO_COUNTDOWN_PUSH_ENABLED=false` and reload: the chip takes up to 30 s and no socket is opened (Network panel); (3) stop operation-service: polling takes over with no error shown; (4) a card, bank-transfer, partner, trial and FREE user: no token request, no socket; (5) let a code plan run out and the hourly check withdraw it: the page drops the meter within seconds of the job.
> **Unconfirmed / found:** nothing was run against a live Redis, a live gateway or a signed-in browser (the gateway end-to-end test uses an in-memory Redis double). The push cannot be faster than money-service's 5-second outbox poll.
